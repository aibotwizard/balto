package app

// Link-based access (UC-02, UC-18, UC-19 A2, UC-20 A5 and A6, UC-27): whoever holds the team's
// join link joins it, and each device keeps a member token. There is no password and no email.
// The join secret, the device links and the member tokens are stored only as hashes (rule 15).
// Replaces legacy auth/{codes,identity,sessions}.ts, core/teams/{invites,domains}.ts and the
// creating and joining parts of core/teams/teams.ts (plan, section "The access model").

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"strings"
	"time"

	"balto/internal/domain/core"
	"balto/internal/platform"
	"balto/internal/store"
)

const (
	// DeviceLinkMinutes is how long a device link works (UC-27 A1).
	DeviceLinkMinutes = 15
	// MaxAvatarBytes is the largest picture once decoded (UC-02 E3).
	MaxAvatarBytes = 64 * 1024
	maxNameLength  = 100
)

// LinkInvalid is the one answer for a wrong team, a wrong secret, a rotated join link and a used
// or expired device link (UC-02 E1, UC-27 E1). It never says whether the team exists.
func LinkInvalid() *core.Refused {
	return core.Refuse(404, "link_invalid", "This link does not work any more. Ask a teammate for the current one.")
}

// IsLinkInvalid is true for that answer, which the HTTP layer counts among the wrong secrets.
func IsLinkInvalid(err error) bool {
	var r *core.Refused
	return errors.As(err, &r) && r.Code == "link_invalid"
}

// NotSignedIn is the answer to a request without a member token that works (UC-02 E6, UC-27 E2).
func NotSignedIn() *core.Refused {
	return core.Refuse(401, "not_signed_in", "Open your team's link to continue.")
}

func joinSecretHash(d *Deps, secret string) string {
	return platform.HashSecret(d.Config.Pepper, "join", secret)
}

// MemberTokenID is the id of a member token's document: its hash.
func MemberTokenID(d *Deps, token string) string {
	return platform.HashSecret(d.Config.Pepper, "member", token)
}

func deviceLinkID(d *Deps, secret string) string {
	return platform.HashSecret(d.Config.Pepper, "device", secret)
}

// JoinLinkOf is the team's join link: the secret after the #, so it never reaches a server log.
func JoinLinkOf(d *Deps, teamID, secret string) string {
	return strings.TrimRight(d.Config.BaseURL, "/") + "/join/" + teamID + "#" + secret
}

func deviceLinkOf(d *Deps, teamID, secret string) string {
	return strings.TrimRight(d.Config.BaseURL, "/") + "/device/" + teamID + "#" + secret
}

// ------------------------------------------------------------------ inputs and answers

// AvatarInput is the AvatarInput schema.
type AvatarInput struct {
	Mime   *string `json:"mime"`
	Data   *string `json:"data"`
	Remove *bool   `json:"remove"`
}

// TeamCreate is the body of POST /teams.
type TeamCreate struct {
	Name      string       `json:"name"`
	FirstName string       `json:"firstName"`
	LastName  string       `json:"lastName"`
	Avatar    *AvatarInput `json:"avatar"`
}

// JoinInput is the body of POST /join.
type JoinInput struct {
	TeamID    string       `json:"teamId"`
	Secret    string       `json:"secret"`
	FirstName string       `json:"firstName"`
	LastName  string       `json:"lastName"`
	Avatar    *AvatarInput `json:"avatar"`
}

// LinkInput is the body of POST /join/preview and POST /device.
type LinkInput struct {
	TeamID string `json:"teamId"`
	Secret string `json:"secret"`
}

// TeamRef is a team's id and name.
type TeamRef struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// AccessGranted is what a device keeps after creating or joining a team. The member token is shown here only.
type AccessGranted struct {
	Team        TeamRef         `json:"team"`
	Member      MemberViewModel `json:"member"`
	MemberToken string          `json:"memberToken"`
	JoinLink    *string         `json:"joinLink"`
}

// JoinPreview is the team a join link opens.
type JoinPreview struct {
	TeamName    string `json:"teamName"`
	MemberCount int    `json:"memberCount"`
}

// SessionInfo is whose member token this is.
type SessionInfo struct {
	State  string          `json:"state"`
	Member MemberViewModel `json:"member"`
	Team   TeamRef         `json:"team"`
}

// DeviceLink is a one-time link for another device.
type DeviceLink struct {
	URL       string `json:"url"`
	ExpiresAt string `json:"expiresAt"`
}

// JoinLink is a new join link.
type JoinLink struct {
	JoinLink  string `json:"joinLink"`
	ChangedAt string `json:"changedAt"`
}

// ------------------------------------------------------------------ names and pictures

// cleanName is a name without spaces at either end, refused when empty or too long (UC-02 E7, UC-18 E1).
func cleanName(value, field, message string) (string, error) {
	v := strings.TrimSpace(value)
	if v == "" || len([]rune(v)) > maxNameLength {
		return "", core.Refuse(400, "name_missing", message).WithField(field)
	}
	return v, nil
}

func personName(firstName, lastName string) (string, string, error) {
	first, err := cleanName(firstName, "firstName", "Enter your name and surname.")
	if err != nil {
		return "", "", err
	}
	last, err := cleanName(lastName, "lastName", "Enter your name and surname.")
	if err != nil {
		return "", "", err
	}
	return first, last, nil
}

// checkNameFree is UC-02 E2: the full name is unique among the team's active members, compared
// without regard to case. exceptID is the member whose own name it may be.
func checkNameFree(ctx context.Context, r store.Reader, teamID, firstName, lastName, exceptID string) error {
	members, err := store.Query[core.MemberDoc](ctx, r, core.CMembers, []store.Filter{store.F("teamId", store.Eq, teamID)})
	if err != nil {
		return err
	}
	for _, m := range members {
		if m.ID == exceptID || m.Status != core.MemberActive {
			continue
		}
		if strings.EqualFold(m.FirstName, firstName) && strings.EqualFold(m.LastName, lastName) {
			return core.Refuse(409, "name_taken", "Someone in this team already has this name. Add something that tells you apart, for example a middle initial.").WithField("lastName")
		}
	}
	return nil
}

func avatarInvalid() *core.Refused {
	return core.Refuse(400, "avatar_invalid", "Choose a PNG, JPEG or WebP picture of at most 64 KB.").WithField("avatar")
}

// decodeAvatar checks a picture (UC-02 E3): at most 64 KB once decoded, and its first bytes match
// the type it claims.
func decodeAvatar(input *AvatarInput) (mime string, data []byte, err error) {
	if input == nil || input.Mime == nil || input.Data == nil {
		return "", nil, avatarInvalid()
	}
	raw := strings.TrimSpace(*input.Data)
	data, decodeErr := base64.StdEncoding.DecodeString(raw)
	if decodeErr != nil {
		data, decodeErr = base64.RawStdEncoding.DecodeString(raw)
	}
	if decodeErr != nil || len(data) == 0 || len(data) > MaxAvatarBytes {
		return "", nil, avatarInvalid()
	}
	var kind string
	switch {
	case bytes.HasPrefix(data, []byte{0x89, 0x50, 0x4E, 0x47}):
		kind = "image/png"
	case bytes.HasPrefix(data, []byte{0xFF, 0xD8, 0xFF}):
		kind = "image/jpeg"
	case len(data) >= 12 && string(data[0:4]) == "RIFF" && string(data[8:12]) == "WEBP":
		kind = "image/webp"
	}
	if kind == "" || kind != *input.Mime {
		return "", nil, avatarInvalid()
	}
	return kind, data, nil
}

func avatarDoc(teamID, memberID, mime string, data []byte, at string) core.AvatarDoc {
	sum := sha256.Sum256(data)
	return core.AvatarDoc{TeamID: teamID, MemberID: memberID, Mime: mime, Data: base64.StdEncoding.EncodeToString(data), Sha256: hex.EncodeToString(sum[:]), CreatedAt: at}
}

// newMemberToken stores a new member token in the transaction and returns it. Only its hash is kept.
func newMemberToken(ctx context.Context, tx store.Tx, d *Deps, teamID, memberID string) (string, error) {
	token := platform.MemberTokenPrefix + platform.RandomToken(32)
	doc := core.MemberTokenDoc{TeamID: teamID, MemberID: memberID, CreatedAt: d.NowISO()}
	if err := tx.Create(ctx, core.CMemberTokens, MemberTokenID(d, token), doc); err != nil {
		return "", err
	}
	return token, nil
}

// findJoinTeam is the team whose current join secret this is, or link_invalid.
func findJoinTeam(ctx context.Context, r store.Reader, d *Deps, teamID, secret string) (*core.TeamDoc, error) {
	team, err := store.Get[core.TeamDoc](ctx, r, core.CTeams, teamID)
	if err != nil {
		return nil, err
	}
	if team == nil || team.JoinSecretHash == "" || !platform.SameHash(team.JoinSecretHash, joinSecretHash(d, secret)) {
		return nil, LinkInvalid()
	}
	return team, nil
}

// ------------------------------------------------------------------ creating and joining

// CreateTeam is UC-18: the person names a team, becomes its admin and gets a member token and the join link.
func CreateTeam(ctx context.Context, d *Deps, input TeamCreate) (AccessGranted, error) {
	if !d.Config.AllowCreate {
		// UC-18 A3, E3: only the first team.
		existing, err := store.Query[core.TeamDoc](ctx, d.Store, core.CTeams, nil, store.QueryOptions{Limit: 1})
		if err != nil {
			return AccessGranted{}, err
		}
		if len(existing) > 0 {
			return AccessGranted{}, core.Refuse(403, "create_closed", "This Balto does not allow new teams. Ask its operator.")
		}
	}
	name, err := cleanName(input.Name, "name", "Give the team a name.")
	if err != nil {
		return AccessGranted{}, err
	}
	firstName, lastName, err := personName(input.FirstName, input.LastName)
	if err != nil {
		return AccessGranted{}, err
	}
	var mime string
	var picture []byte
	if input.Avatar != nil {
		if mime, picture, err = decodeAvatar(input.Avatar); err != nil {
			return AccessGranted{}, err
		}
	}

	now := d.NowISO()
	teamID := platform.RandomID()
	memberID := platform.RandomID()
	secret := platform.RandomToken(32)
	team := core.TeamDoc{
		Name:              name,
		WhoMayAddProjects: core.AnyMember,
		Version:           1,
		CreatedAt:         now,
		JoinSecretHash:    joinSecretHash(d, secret),
		JoinLinkChangedAt: now,
	}
	member := core.MemberDoc{
		TeamID: teamID, FirstName: firstName, LastName: lastName,
		Role: core.RoleAdmin, Status: core.MemberActive, ProjectIDs: []string{}, CreatedAt: now,
	}
	var token string
	err = d.Store.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
		if picture != nil {
			avatarID := platform.RandomID()
			member.AvatarID = &avatarID
			if err := tx.Create(ctx, core.CAvatars, avatarID, avatarDoc(teamID, memberID, mime, picture, now)); err != nil {
				return err
			}
		}
		if err := tx.Create(ctx, core.CTeams, teamID, team); err != nil {
			return err
		}
		if err := tx.Create(ctx, core.CMembers, memberID, member); err != nil {
			return err
		}
		var err error
		if token, err = newMemberToken(ctx, tx, d, teamID, memberID); err != nil {
			return err
		}
		return AuditInTx(ctx, tx, d, AuditInput{TeamID: teamID, Target: "team:" + teamID, Action: "team_created", Cause: "member:" + memberID})
	})
	if err != nil {
		return AccessGranted{}, err
	}
	member.ID = memberID
	link := JoinLinkOf(d, teamID, secret)
	return AccessGranted{Team: TeamRef{ID: teamID, Name: name}, Member: MemberView(&member, d.Now(), true), MemberToken: token, JoinLink: &link}, nil
}

// PreviewJoin is UC-02 step 2: the team a join link opens and how many members it has.
func PreviewJoin(ctx context.Context, d *Deps, input LinkInput) (JoinPreview, error) {
	team, err := findJoinTeam(ctx, d.Store, d, input.TeamID, input.Secret)
	if err != nil {
		return JoinPreview{}, err
	}
	members, err := store.Query[core.MemberDoc](ctx, d.Store, core.CMembers, []store.Filter{store.F("teamId", store.Eq, team.ID), store.F("status", store.Eq, string(core.MemberActive))})
	if err != nil {
		return JoinPreview{}, err
	}
	return JoinPreview{TeamName: team.Name, MemberCount: len(members)}, nil
}

// JoinTeam is UC-02 step 4: whoever holds the link joins at once, allocated to all of the team's projects.
func JoinTeam(ctx context.Context, d *Deps, input JoinInput) (AccessGranted, error) {
	team, err := findJoinTeam(ctx, d.Store, d, input.TeamID, input.Secret)
	if err != nil {
		return AccessGranted{}, err
	}
	firstName, lastName, err := personName(input.FirstName, input.LastName)
	if err != nil {
		return AccessGranted{}, err
	}
	var mime string
	var picture []byte
	if input.Avatar != nil {
		if mime, picture, err = decodeAvatar(input.Avatar); err != nil {
			return AccessGranted{}, err
		}
	}
	now := d.NowISO()
	memberID := platform.RandomID()
	member := core.MemberDoc{
		TeamID: team.ID, FirstName: firstName, LastName: lastName,
		Role: core.RoleMember, Status: core.MemberActive, CreatedAt: now,
	}
	var token string
	err = d.Store.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
		// Read again in the transaction: the link may have been rotated, the name taken a moment ago.
		if _, err := findJoinTeam(ctx, tx, d, input.TeamID, input.Secret); err != nil {
			return err
		}
		if err := checkNameFree(ctx, tx, team.ID, firstName, lastName, ""); err != nil {
			return err
		}
		projects, err := store.Query[core.ProjectDoc](ctx, tx, core.CProjects, []store.Filter{store.F("teamId", store.Eq, team.ID)})
		if err != nil {
			return err
		}
		member.ProjectIDs = []string{}
		for _, p := range projects {
			if p.ArchivedAt == nil {
				member.ProjectIDs = append(member.ProjectIDs, p.ID)
			}
		}
		if picture != nil {
			avatarID := platform.RandomID()
			member.AvatarID = &avatarID
			if err := tx.Create(ctx, core.CAvatars, avatarID, avatarDoc(team.ID, memberID, mime, picture, now)); err != nil {
				return err
			}
		}
		if err := tx.Create(ctx, core.CMembers, memberID, member); err != nil {
			return err
		}
		if token, err = newMemberToken(ctx, tx, d, team.ID, memberID); err != nil {
			return err
		}
		return AuditInTx(ctx, tx, d, AuditInput{TeamID: team.ID, Target: "member:" + memberID, Action: "joined", Cause: "join_link"})
	})
	if err != nil {
		return AccessGranted{}, err
	}
	if err := TouchTeam(ctx, d, team.ID); err != nil {
		return AccessGranted{}, err
	}
	member.ID = memberID
	link := JoinLinkOf(d, team.ID, input.Secret)
	return AccessGranted{Team: TeamRef{ID: team.ID, Name: team.Name}, Member: MemberView(&member, d.Now(), false), MemberToken: token, JoinLink: &link}, nil
}

// ------------------------------------------------------------------ member tokens

// AuthenticateMember is the active member of a member token, with the token's id. Every token
// that does not work gets the same answer, 401 not_signed_in.
func AuthenticateMember(ctx context.Context, d *Deps, token string) (*core.MemberDoc, string, error) {
	if !strings.HasPrefix(token, platform.MemberTokenPrefix) {
		return nil, "", NotSignedIn()
	}
	id := MemberTokenID(d, token)
	doc, err := store.Get[core.MemberTokenDoc](ctx, d.Store, core.CMemberTokens, id)
	if err != nil {
		return nil, "", err
	}
	if doc == nil || doc.RevokedAt != nil {
		return nil, "", NotSignedIn()
	}
	member, err := store.Get[core.MemberDoc](ctx, d.Store, core.CMembers, doc.MemberID)
	if err != nil {
		return nil, "", err
	}
	if member == nil || member.Status != core.MemberActive || member.TeamID != doc.TeamID {
		return nil, "", NotSignedIn()
	}
	return member, id, nil
}

// Session is GET /session.
func Session(ctx context.Context, d *Deps, member *core.MemberDoc) (SessionInfo, error) {
	team, err := store.Get[core.TeamDoc](ctx, d.Store, core.CTeams, member.TeamID)
	if err != nil {
		return SessionInfo{}, err
	}
	name := ""
	if team != nil {
		name = team.Name
	}
	return SessionInfo{State: "member", Member: MemberView(member, d.Now(), member.Role == core.RoleAdmin), Team: TeamRef{ID: member.TeamID, Name: name}}, nil
}

// EndSession is UC-02 A4: this device's member token stops working. The member stays in the team.
func EndSession(ctx context.Context, d *Deps, tokenID string) error {
	return d.Store.Update(ctx, core.CMemberTokens, tokenID, map[string]any{"revokedAt": d.NowISO()})
}

// ------------------------------------------------------------------ device links

// CreateDeviceLink is UC-27 A1: a link that opens Balto on another device as the same member,
// once, for 15 minutes. Only its hash is stored.
func CreateDeviceLink(ctx context.Context, d *Deps, member *core.MemberDoc) (DeviceLink, error) {
	secret := platform.RandomToken(32)
	now := d.Now()
	expiresAt := iso(now.Add(DeviceLinkMinutes * time.Minute))
	doc := core.DeviceLinkDoc{TeamID: member.TeamID, MemberID: member.ID, CreatedAt: iso(now), ExpiresAt: expiresAt}
	if err := d.Store.Create(ctx, core.CDeviceLinks, deviceLinkID(d, secret), doc); err != nil {
		return DeviceLink{}, err
	}
	if err := Audit(ctx, d, AuditInput{TeamID: member.TeamID, Target: "member:" + member.ID, Action: "device_link_created", Cause: "member:" + member.ID}); err != nil {
		return DeviceLink{}, err
	}
	return DeviceLink{URL: deviceLinkOf(d, member.TeamID, secret), ExpiresAt: expiresAt}, nil
}

// UseDeviceLink gives the member of a device link a new member token. A wrong, used or expired
// link answers link_invalid (UC-27 E1).
func UseDeviceLink(ctx context.Context, d *Deps, input LinkInput) (AccessGranted, error) {
	id := deviceLinkID(d, input.Secret)
	var token string
	var member *core.MemberDoc
	var team *core.TeamDoc
	err := d.Store.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
		link, err := store.Get[core.DeviceLinkDoc](ctx, tx, core.CDeviceLinks, id)
		if err != nil {
			return err
		}
		now := d.NowISO()
		if link == nil || link.TeamID != input.TeamID || link.UsedAt != nil || link.ExpiresAt <= now {
			return LinkInvalid()
		}
		if member, err = store.Get[core.MemberDoc](ctx, tx, core.CMembers, link.MemberID); err != nil {
			return err
		}
		if team, err = store.Get[core.TeamDoc](ctx, tx, core.CTeams, link.TeamID); err != nil {
			return err
		}
		if member == nil || member.Status != core.MemberActive || member.TeamID != link.TeamID || team == nil {
			return LinkInvalid()
		}
		if err := tx.Update(ctx, core.CDeviceLinks, id, map[string]any{"usedAt": now}); err != nil {
			return err
		}
		if token, err = newMemberToken(ctx, tx, d, link.TeamID, link.MemberID); err != nil {
			return err
		}
		return AuditInTx(ctx, tx, d, AuditInput{TeamID: link.TeamID, Target: "member:" + link.MemberID, Action: "device_link_used", Cause: "member:" + link.MemberID})
	})
	if err != nil {
		return AccessGranted{}, err
	}
	// A device link carries no join secret, so the device gets no join link (UC-19 A1).
	return AccessGranted{Team: TeamRef{ID: team.ID, Name: team.Name}, Member: MemberView(member, d.Now(), member.Role == core.RoleAdmin), MemberToken: token, JoinLink: nil}, nil
}

// ------------------------------------------------------------------ the join link

// RotateJoinLink is UC-19 A2: a new secret at once; the old link stops working. Members already
// in the team are not affected.
func RotateJoinLink(ctx context.Context, d *Deps, admin *core.MemberDoc) (JoinLink, error) {
	if err := RequireAdmin(admin); err != nil {
		return JoinLink{}, err
	}
	secret := platform.RandomToken(32)
	now := d.NowISO()
	err := d.Store.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
		team, err := store.Get[core.TeamDoc](ctx, tx, core.CTeams, admin.TeamID)
		if err != nil {
			return err
		}
		if team == nil {
			return core.Refuse(404, "not_found", "The team no longer exists.")
		}
		if err := tx.Update(ctx, core.CTeams, team.ID, map[string]any{"joinSecretHash": joinSecretHash(d, secret), "joinLinkChangedAt": now, "version": team.Version + 1}); err != nil {
			return err
		}
		return AuditInTx(ctx, tx, d, AuditInput{TeamID: team.ID, Target: "team:" + team.ID, Action: "join_link_rotated", Cause: "member:" + admin.ID})
	})
	if err != nil {
		return JoinLink{}, err
	}
	return JoinLink{JoinLink: JoinLinkOf(d, admin.TeamID, secret), ChangedAt: now}, nil
}

// ------------------------------------------------------------------ leaving and removing

// LeaveTeam is UC-20 A6. The last admin cannot leave while other members are in the team (E1).
func LeaveTeam(ctx context.Context, d *Deps, member *core.MemberDoc) error {
	if member.Role == core.RoleAdmin {
		members, err := TeamMembers(ctx, d, member.TeamID)
		if err != nil {
			return err
		}
		admins, others := 0, 0
		for _, m := range members {
			if m.Status != core.MemberActive {
				continue
			}
			if m.Role == core.RoleAdmin {
				admins++
			}
			if m.ID != member.ID {
				others++
			}
		}
		if admins <= 1 && others > 0 {
			return core.Refuse(409, "last_admin", "Name another admin first: a team needs at least one.")
		}
	}
	return removeMember(ctx, d, member, "left", "member:"+member.ID)
}

// RemoveMember is UC-20 A5: an admin removes a member, whose every token stops working at once.
// An admin does not remove themselves: they leave (E3).
func RemoveMember(ctx context.Context, d *Deps, admin *core.MemberDoc, memberID string) error {
	if err := RequireAdmin(admin); err != nil {
		return err
	}
	target, err := store.Get[core.MemberDoc](ctx, d.Store, core.CMembers, memberID)
	if err != nil {
		return err
	}
	if target == nil || target.TeamID != admin.TeamID || target.Status != core.MemberActive {
		return core.Refuse(404, "not_found", "There is no such member.")
	}
	if target.ID == admin.ID {
		return core.Refuse(409, "cannot_remove_yourself", "You cannot remove yourself. Leave the team in Settings instead.")
	}
	return removeMember(ctx, d, target, "member_removed", "member:"+admin.ID)
}

// removeMember takes the member out of the team: removed, every member token and API token revoked.
// Their history stays in the timelines, under their name.
func removeMember(ctx context.Context, d *Deps, member *core.MemberDoc, action, cause string) error {
	now := d.NowISO()
	err := d.Store.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
		if err := tx.Update(ctx, core.CMembers, member.ID, map[string]any{"status": core.MemberRemoved}); err != nil {
			return err
		}
		tokens, err := store.Query[core.MemberTokenDoc](ctx, tx, core.CMemberTokens, []store.Filter{store.F("memberId", store.Eq, member.ID)})
		if err != nil {
			return err
		}
		for _, t := range tokens {
			if t.RevokedAt == nil {
				if err := tx.Update(ctx, core.CMemberTokens, t.ID, map[string]any{"revokedAt": now}); err != nil {
					return err
				}
			}
		}
		apiTokens, err := store.Query[core.ApiTokenDoc](ctx, tx, core.CApiTokens, []store.Filter{store.F("memberId", store.Eq, member.ID)})
		if err != nil {
			return err
		}
		for _, t := range apiTokens {
			if t.RevokedAt == nil {
				if err := tx.Update(ctx, core.CApiTokens, t.ID, map[string]any{"revokedAt": now}); err != nil {
					return err
				}
			}
		}
		return AuditInTx(ctx, tx, d, AuditInput{TeamID: member.TeamID, Target: "member:" + member.ID, Action: action, Cause: cause})
	})
	if err != nil {
		return err
	}
	// UC-20 A5: they are taken out of every review plan (UC-22 E3), their open MRs go to "Needs
	// owner" and the reviews they held wait for another reviewer.
	if _, err := LeavePlansOutsideProjects(ctx, d, member, []string{}, cause); err != nil {
		return err
	}
	if err := ReprocessOpenMergeRequests(ctx, d, member.TeamID); err != nil {
		return err
	}
	if err := RetryNaming(ctx, d, member.TeamID); err != nil {
		return err
	}
	return TouchTeam(ctx, d, member.TeamID)
}

// ------------------------------------------------------------------ avatars

// SetAvatar is UC-02 A7: a member adds, changes or removes their picture.
func SetAvatar(ctx context.Context, d *Deps, member *core.MemberDoc, input AvatarInput) (MemberViewModel, error) {
	after := *member
	now := d.NowISO()
	remove := input.Remove != nil && *input.Remove
	var mime string
	var picture []byte
	if !remove {
		var err error
		if mime, picture, err = decodeAvatar(&input); err != nil {
			return MemberViewModel{}, err
		}
	}
	err := d.Store.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
		if member.AvatarID != nil {
			if err := tx.Delete(ctx, core.CAvatars, *member.AvatarID); err != nil {
				return err
			}
		}
		after.AvatarID = nil
		if !remove {
			avatarID := platform.RandomID()
			if err := tx.Create(ctx, core.CAvatars, avatarID, avatarDoc(member.TeamID, member.ID, mime, picture, now)); err != nil {
				return err
			}
			after.AvatarID = &avatarID
		}
		return tx.Update(ctx, core.CMembers, member.ID, map[string]any{"avatarId": after.AvatarID})
	})
	if err != nil {
		return MemberViewModel{}, err
	}
	if err := TouchTeam(ctx, d, member.TeamID); err != nil {
		return MemberViewModel{}, err
	}
	return MemberView(&after, d.Now(), member.Role == core.RoleAdmin), nil
}

// Avatar is a stored picture's type and bytes; nil when there is none.
func Avatar(ctx context.Context, d *Deps, id string) (mime string, data []byte, err error) {
	doc, err := store.Get[core.AvatarDoc](ctx, d.Store, core.CAvatars, id)
	if err != nil || doc == nil {
		return "", nil, err
	}
	data, err = base64.StdEncoding.DecodeString(doc.Data)
	if err != nil {
		return "", nil, err
	}
	return doc.Mime, data, nil
}
