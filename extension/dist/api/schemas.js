// Generated from api/openapi.yaml by scripts/generate-api.mjs. Never edit by hand.
export const schemas = {
    "$id": "balto",
    "components": {
        "schemas": {
            "Ok": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "ok"
                ],
                "properties": {
                    "ok": {
                        "type": "boolean"
                    }
                }
            },
            "Health": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "status",
                    "version"
                ],
                "properties": {
                    "status": {
                        "type": "string",
                        "enum": [
                            "ok"
                        ]
                    },
                    "version": {
                        "type": "string"
                    }
                }
            },
            "Refusal": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "error",
                    "message"
                ],
                "properties": {
                    "error": {
                        "type": "string",
                        "description": "A stable code such as `token_refused` or `unknown_field`"
                    },
                    "message": {
                        "type": "string",
                        "description": "A sentence a person can read"
                    },
                    "field": {
                        "type": "string"
                    },
                    "retryAfterSeconds": {
                        "type": "integer"
                    }
                }
            },
            "GitLabUserRef": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "username",
                    "name",
                    "isBot"
                ],
                "properties": {
                    "username": {
                        "type": "string",
                        "maxLength": 255
                    },
                    "name": {
                        "type": "string",
                        "maxLength": 255
                    },
                    "isBot": {
                        "type": "boolean"
                    }
                }
            },
            "ReviewState": {
                "type": "string",
                "enum": [
                    "unreviewed",
                    "review_started",
                    "reviewed",
                    "requested_changes",
                    "approved"
                ]
            },
            "ActivityKind": {
                "type": "string",
                "enum": [
                    "marked_ready",
                    "marked_draft",
                    "review_requested",
                    "review_submitted",
                    "changes_requested",
                    "approved",
                    "approval_removed",
                    "pushed",
                    "commented",
                    "merged",
                    "closed",
                    "reopened"
                ]
            },
            "MrObservation": {
                "description": "What a browser saw of one MR at one moment. Metadata only.",
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "gitlabUrl",
                    "projectPath",
                    "iid",
                    "webUrl",
                    "title",
                    "state",
                    "draft",
                    "author",
                    "assignees",
                    "reviewers",
                    "approvedBy",
                    "approvalsStillRequired",
                    "pipeline",
                    "hasConflicts",
                    "labels",
                    "sourceBranch",
                    "targetBranch",
                    "changedLines",
                    "changedPaths",
                    "jiraKeys",
                    "jiraUrl",
                    "aiFindings",
                    "hasEvidenceBlock",
                    "activity",
                    "gitlabUpdatedAt",
                    "trigger",
                    "readerVersion",
                    "gitlabVersion"
                ],
                "properties": {
                    "gitlabUrl": {
                        "type": "string",
                        "maxLength": 500
                    },
                    "projectPath": {
                        "type": "string",
                        "maxLength": 500
                    },
                    "iid": {
                        "type": "integer",
                        "minimum": 1
                    },
                    "webUrl": {
                        "type": "string",
                        "maxLength": 1000
                    },
                    "title": {
                        "type": "string",
                        "maxLength": 500
                    },
                    "state": {
                        "type": "string",
                        "enum": [
                            "opened",
                            "merged",
                            "closed"
                        ]
                    },
                    "draft": {
                        "type": "boolean"
                    },
                    "author": {
                        "$ref": "#/components/schemas/GitLabUserRef"
                    },
                    "assignees": {
                        "type": "array",
                        "maxItems": 50,
                        "items": {
                            "$ref": "#/components/schemas/GitLabUserRef"
                        }
                    },
                    "reviewers": {
                        "type": "array",
                        "maxItems": 50,
                        "items": {
                            "type": "object",
                            "additionalProperties": false,
                            "required": [
                                "user",
                                "state"
                            ],
                            "properties": {
                                "user": {
                                    "$ref": "#/components/schemas/GitLabUserRef"
                                },
                                "state": {
                                    "$ref": "#/components/schemas/ReviewState"
                                }
                            }
                        }
                    },
                    "approvedBy": {
                        "type": "array",
                        "maxItems": 50,
                        "items": {
                            "$ref": "#/components/schemas/GitLabUserRef"
                        }
                    },
                    "approvalsStillRequired": {
                        "type": "integer",
                        "minimum": 0,
                        "nullable": true
                    },
                    "pipeline": {
                        "type": "string",
                        "enum": [
                            "none",
                            "running",
                            "success",
                            "failed"
                        ]
                    },
                    "hasConflicts": {
                        "type": "boolean"
                    },
                    "labels": {
                        "type": "array",
                        "maxItems": 100,
                        "items": {
                            "type": "string",
                            "maxLength": 255
                        }
                    },
                    "sourceBranch": {
                        "type": "string",
                        "maxLength": 500
                    },
                    "targetBranch": {
                        "type": "string",
                        "maxLength": 500
                    },
                    "changedLines": {
                        "type": "integer",
                        "minimum": 0,
                        "nullable": true
                    },
                    "changedPaths": {
                        "description": "Paths only, used by lanes in Phase 3",
                        "type": "array",
                        "nullable": true,
                        "maxItems": 1000,
                        "items": {
                            "type": "string",
                            "maxLength": 1000
                        }
                    },
                    "jiraKeys": {
                        "type": "array",
                        "maxItems": 20,
                        "items": {
                            "type": "string",
                            "maxLength": 50
                        }
                    },
                    "jiraUrl": {
                        "type": "string",
                        "maxLength": 1000,
                        "nullable": true
                    },
                    "aiFindings": {
                        "description": "Counts only, never the text of a finding",
                        "type": "object",
                        "nullable": true,
                        "additionalProperties": false,
                        "required": [
                            "open",
                            "answered",
                            "criticalDismissed"
                        ],
                        "properties": {
                            "open": {
                                "type": "integer",
                                "minimum": 0
                            },
                            "answered": {
                                "type": "integer",
                                "minimum": 0
                            },
                            "criticalDismissed": {
                                "type": "integer",
                                "minimum": 0
                            }
                        }
                    },
                    "hasEvidenceBlock": {
                        "type": "boolean"
                    },
                    "activity": {
                        "type": "array",
                        "maxItems": 2000,
                        "items": {
                            "type": "object",
                            "additionalProperties": false,
                            "required": [
                                "kind",
                                "actor",
                                "at"
                            ],
                            "properties": {
                                "kind": {
                                    "$ref": "#/components/schemas/ActivityKind"
                                },
                                "actor": {
                                    "$ref": "#/components/schemas/GitLabUserRef"
                                },
                                "at": {
                                    "type": "string",
                                    "format": "date-time"
                                }
                            }
                        }
                    },
                    "gitlabUpdatedAt": {
                        "type": "string",
                        "format": "date-time"
                    },
                    "trigger": {
                        "type": "string",
                        "enum": [
                            "overview",
                            "page_open",
                            "click",
                            "background",
                            "fresh_look",
                            "history_import",
                            "by_hand"
                        ],
                        "description": "`by_hand` is set only by the app (UC-26); the public API refuses it"
                    },
                    "readerVersion": {
                        "type": "string",
                        "maxLength": 50
                    },
                    "gitlabVersion": {
                        "type": "string",
                        "maxLength": 50,
                        "nullable": true
                    }
                }
            },
            "ObservationBatch": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "observations"
                ],
                "properties": {
                    "observations": {
                        "type": "array",
                        "maxItems": 200,
                        "items": {
                            "$ref": "#/components/schemas/MrObservation"
                        }
                    },
                    "complete": {
                        "description": "With `projectPath`, the batch is the full set of that project's open MRs",
                        "type": "boolean"
                    },
                    "projectPath": {
                        "type": "string",
                        "maxLength": 500
                    },
                    "extensionVersion": {
                        "type": "string",
                        "maxLength": 50
                    },
                    "gitlabUser": {
                        "description": "Who is signed in to GitLab in the sending browser. Balto stores the username with the member.",
                        "allOf": [
                            {
                                "$ref": "#/components/schemas/GitLabUserRef"
                            }
                        ]
                    },
                    "stillTheSame": {
                        "description": "MRs that look exactly as this browser last sent them (UC-24 A8). Each moves \"last seen\" only.",
                        "type": "array",
                        "maxItems": 200,
                        "items": {
                            "$ref": "#/components/schemas/StillTheSame"
                        }
                    },
                    "historyImport": {
                        "description": "Progress of this browser's 90-day history import of one project (UC-01 step 8, E7)",
                        "allOf": [
                            {
                                "$ref": "#/components/schemas/HistoryImportProgress"
                            }
                        ]
                    }
                }
            },
            "StillTheSame": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "gitlabUrl",
                    "projectPath",
                    "iid",
                    "webUrl",
                    "fingerprint",
                    "trigger"
                ],
                "properties": {
                    "gitlabUrl": {
                        "type": "string",
                        "maxLength": 500
                    },
                    "projectPath": {
                        "type": "string",
                        "maxLength": 500
                    },
                    "iid": {
                        "type": "integer",
                        "minimum": 1
                    },
                    "webUrl": {
                        "type": "string",
                        "maxLength": 1000
                    },
                    "fingerprint": {
                        "description": "The first 32 hex digits of the SHA-256 of the observation's observed fields in canonical form, as last sent in full",
                        "type": "string",
                        "minLength": 32,
                        "maxLength": 32
                    },
                    "trigger": {
                        "type": "string",
                        "enum": [
                            "overview",
                            "page_open",
                            "click",
                            "background",
                            "fresh_look",
                            "history_import",
                            "by_hand"
                        ]
                    }
                }
            },
            "HistoryImportProgress": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "projectPath",
                    "read",
                    "total",
                    "done"
                ],
                "properties": {
                    "projectPath": {
                        "type": "string",
                        "maxLength": 500
                    },
                    "read": {
                        "type": "integer",
                        "minimum": 0
                    },
                    "total": {
                        "type": "integer",
                        "minimum": 0,
                        "nullable": true
                    },
                    "done": {
                        "type": "boolean"
                    }
                }
            },
            "ObservationResult": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "results",
                    "freshLooks"
                ],
                "properties": {
                    "results": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "additionalProperties": false,
                            "required": [
                                "webUrl",
                                "outcome"
                            ],
                            "properties": {
                                "webUrl": {
                                    "type": "string"
                                },
                                "outcome": {
                                    "type": "string",
                                    "enum": [
                                        "stored",
                                        "unchanged",
                                        "refused",
                                        "send_in_full"
                                    ]
                                },
                                "reason": {
                                    "type": "string"
                                },
                                "mergeRequestId": {
                                    "type": "string"
                                }
                            }
                        }
                    },
                    "freshLooks": {
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/FreshLook"
                        }
                    }
                }
            },
            "FreshLook": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "webUrl",
                    "projectPath",
                    "iid",
                    "reason"
                ],
                "properties": {
                    "webUrl": {
                        "type": "string"
                    },
                    "projectPath": {
                        "type": "string"
                    },
                    "iid": {
                        "type": "integer"
                    },
                    "reason": {
                        "type": "string",
                        "enum": [
                            "missing_from_snapshot",
                            "before_reminder",
                            "member_asked"
                        ]
                    }
                }
            },
            "FreshLooks": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "freshLooks"
                ],
                "properties": {
                    "freshLooks": {
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/FreshLook"
                        }
                    }
                }
            },
            "ReaderReport": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "gitlabVersion",
                    "readerVersion",
                    "detail"
                ],
                "properties": {
                    "gitlabVersion": {
                        "type": "string",
                        "maxLength": 50,
                        "nullable": true
                    },
                    "readerVersion": {
                        "type": "string",
                        "maxLength": 50
                    },
                    "detail": {
                        "type": "string",
                        "maxLength": 200,
                        "description": "Which field the reader could not find. Never page text."
                    }
                }
            },
            "Me": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "member",
                    "team",
                    "projects",
                    "rights"
                ],
                "properties": {
                    "member": {
                        "type": "object",
                        "additionalProperties": false,
                        "required": [
                            "id",
                            "firstName",
                            "lastName",
                            "role"
                        ],
                        "properties": {
                            "id": {
                                "type": "string"
                            },
                            "firstName": {
                                "type": "string"
                            },
                            "lastName": {
                                "type": "string"
                            },
                            "role": {
                                "type": "string",
                                "enum": [
                                    "admin",
                                    "member"
                                ]
                            }
                        }
                    },
                    "team": {
                        "type": "object",
                        "additionalProperties": false,
                        "required": [
                            "id",
                            "name",
                            "gitlabUrl",
                            "jiraUrl",
                            "aiReviewerUsername"
                        ],
                        "properties": {
                            "id": {
                                "type": "string"
                            },
                            "name": {
                                "type": "string"
                            },
                            "gitlabUrl": {
                                "type": "string",
                                "nullable": true
                            },
                            "jiraUrl": {
                                "type": "string",
                                "nullable": true
                            },
                            "aiReviewerUsername": {
                                "type": "string",
                                "nullable": true
                            }
                        }
                    },
                    "projects": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "additionalProperties": false,
                            "required": [
                                "id",
                                "gitlabPath"
                            ],
                            "properties": {
                                "id": {
                                    "type": "string"
                                },
                                "gitlabPath": {
                                    "type": "string"
                                }
                            }
                        }
                    },
                    "rights": {
                        "type": "array",
                        "items": {
                            "type": "string",
                            "enum": [
                                "sync",
                                "read"
                            ]
                        }
                    }
                }
            },
            "SessionInfo": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "state",
                    "member",
                    "team"
                ],
                "properties": {
                    "state": {
                        "type": "string",
                        "enum": [
                            "member"
                        ]
                    },
                    "member": {
                        "$ref": "#/components/schemas/Member"
                    },
                    "team": {
                        "type": "object",
                        "additionalProperties": false,
                        "required": [
                            "id",
                            "name"
                        ],
                        "properties": {
                            "id": {
                                "type": "string"
                            },
                            "name": {
                                "type": "string"
                            }
                        }
                    }
                }
            },
            "TeamCreate": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "name",
                    "firstName",
                    "lastName"
                ],
                "properties": {
                    "name": {
                        "type": "string",
                        "minLength": 1,
                        "maxLength": 100
                    },
                    "firstName": {
                        "type": "string",
                        "minLength": 1,
                        "maxLength": 100
                    },
                    "lastName": {
                        "type": "string",
                        "minLength": 1,
                        "maxLength": 100
                    },
                    "avatar": {
                        "$ref": "#/components/schemas/AvatarInput"
                    }
                }
            },
            "AccessGranted": {
                "description": "What a device keeps after creating or joining a team. The member token is shown here only.",
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "team",
                    "member",
                    "memberToken",
                    "joinLink"
                ],
                "properties": {
                    "team": {
                        "type": "object",
                        "additionalProperties": false,
                        "required": [
                            "id",
                            "name"
                        ],
                        "properties": {
                            "id": {
                                "type": "string"
                            },
                            "name": {
                                "type": "string"
                            }
                        }
                    },
                    "member": {
                        "$ref": "#/components/schemas/Member"
                    },
                    "memberToken": {
                        "type": "string",
                        "description": "Starts with bm_"
                    },
                    "joinLink": {
                        "type": "string",
                        "nullable": true,
                        "description": "Null after a device link",
                        "which carries no join secret": null
                    }
                }
            },
            "JoinPreviewInput": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "teamId",
                    "secret"
                ],
                "properties": {
                    "teamId": {
                        "type": "string",
                        "minLength": 1,
                        "maxLength": 100
                    },
                    "secret": {
                        "type": "string",
                        "minLength": 1,
                        "maxLength": 200
                    }
                }
            },
            "JoinPreview": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "teamName",
                    "memberCount"
                ],
                "properties": {
                    "teamName": {
                        "type": "string"
                    },
                    "memberCount": {
                        "type": "integer"
                    }
                }
            },
            "JoinInput": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "teamId",
                    "secret",
                    "firstName",
                    "lastName"
                ],
                "properties": {
                    "teamId": {
                        "type": "string",
                        "minLength": 1,
                        "maxLength": 100
                    },
                    "secret": {
                        "type": "string",
                        "minLength": 1,
                        "maxLength": 200
                    },
                    "firstName": {
                        "type": "string",
                        "minLength": 1,
                        "maxLength": 100
                    },
                    "lastName": {
                        "type": "string",
                        "minLength": 1,
                        "maxLength": 100
                    },
                    "avatar": {
                        "$ref": "#/components/schemas/AvatarInput"
                    }
                }
            },
            "DeviceInput": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "teamId",
                    "secret"
                ],
                "properties": {
                    "teamId": {
                        "type": "string",
                        "minLength": 1,
                        "maxLength": 100
                    },
                    "secret": {
                        "type": "string",
                        "minLength": 1,
                        "maxLength": 200
                    }
                }
            },
            "DeviceLink": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "url",
                    "expiresAt"
                ],
                "properties": {
                    "url": {
                        "type": "string"
                    },
                    "expiresAt": {
                        "type": "string",
                        "format": "date-time"
                    }
                }
            },
            "JoinLink": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "joinLink",
                    "changedAt"
                ],
                "properties": {
                    "joinLink": {
                        "type": "string"
                    },
                    "changedAt": {
                        "type": "string",
                        "format": "date-time"
                    }
                }
            },
            "AvatarInput": {
                "description": "A picture resized by the browser to 128 by 128. At most 64 KB once decoded; the type is checked by its first bytes. remove true takes the picture away.",
                "type": "object",
                "additionalProperties": false,
                "properties": {
                    "mime": {
                        "type": "string",
                        "enum": [
                            "image/png",
                            "image/jpeg",
                            "image/webp"
                        ]
                    },
                    "data": {
                        "type": "string",
                        "maxLength": 90000,
                        "description": "Base64 of the picture"
                    },
                    "remove": {
                        "type": "boolean"
                    }
                }
            },
            "Team": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "id",
                    "name",
                    "gitlabUrl",
                    "jiraUrl",
                    "aiReviewerUsername",
                    "addressProposal",
                    "joinLinkChangedAt",
                    "whoMayAddProjects"
                ],
                "properties": {
                    "id": {
                        "type": "string"
                    },
                    "name": {
                        "type": "string"
                    },
                    "gitlabUrl": {
                        "type": "string",
                        "nullable": true
                    },
                    "jiraUrl": {
                        "type": "string",
                        "nullable": true
                    },
                    "aiReviewerUsername": {
                        "type": "string",
                        "nullable": true
                    },
                    "whoMayAddProjects": {
                        "type": "string",
                        "enum": [
                            "any_member",
                            "admins_only"
                        ]
                    },
                    "addressProposal": {
                        "type": "object",
                        "nullable": true,
                        "additionalProperties": false,
                        "required": [
                            "kind",
                            "address",
                            "proposedBy"
                        ],
                        "properties": {
                            "kind": {
                                "type": "string",
                                "enum": [
                                    "gitlab",
                                    "jira"
                                ]
                            },
                            "address": {
                                "type": "string"
                            },
                            "proposedBy": {
                                "type": "string",
                                "description": "The proposing member's name"
                            }
                        }
                    },
                    "joinLinkChangedAt": {
                        "type": "string",
                        "format": "date-time",
                        "description": "When the join link was last made. A device whose saved link is older holds a link that no longer works"
                    }
                }
            },
            "TeamPatch": {
                "type": "object",
                "additionalProperties": false,
                "properties": {
                    "name": {
                        "type": "string",
                        "minLength": 1,
                        "maxLength": 100
                    },
                    "aiReviewerUsername": {
                        "type": "string",
                        "maxLength": 255,
                        "nullable": true
                    },
                    "whoMayAddProjects": {
                        "type": "string",
                        "enum": [
                            "any_member",
                            "admins_only"
                        ]
                    }
                }
            },
            "AddressesInput": {
                "type": "object",
                "additionalProperties": false,
                "properties": {
                    "gitlabUrl": {
                        "type": "string",
                        "maxLength": 500,
                        "nullable": true
                    },
                    "jiraUrl": {
                        "type": "string",
                        "maxLength": 500,
                        "nullable": true
                    },
                    "acceptUnprotected": {
                        "description": "Set after the warning that an http:// address is unprotected",
                        "type": "boolean"
                    },
                    "sameInstallation": {
                        "description": "When a set GitLab address changes, whether it is the same installation at a new address",
                        "type": "boolean"
                    }
                }
            },
            "AddressesResult": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "outcome",
                    "gitlabUrl",
                    "jiraUrl"
                ],
                "properties": {
                    "outcome": {
                        "type": "string",
                        "enum": [
                            "saved",
                            "proposed"
                        ]
                    },
                    "gitlabUrl": {
                        "type": "string",
                        "nullable": true
                    },
                    "jiraUrl": {
                        "type": "string",
                        "nullable": true
                    }
                }
            },
            "ProposalDecision": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "confirm"
                ],
                "properties": {
                    "confirm": {
                        "type": "boolean"
                    }
                }
            },
            "Member": {
                "description": "A member as teammates see them. No speed numbers, no reason for time off.",
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "id",
                    "firstName",
                    "lastName",
                    "avatarUrl",
                    "role",
                    "status",
                    "gitlabUsername",
                    "projectIds",
                    "extensionConnected",
                    "extensionLastReportAt",
                    "problems"
                ],
                "properties": {
                    "id": {
                        "type": "string"
                    },
                    "firstName": {
                        "type": "string"
                    },
                    "lastName": {
                        "type": "string"
                    },
                    "role": {
                        "type": "string",
                        "enum": [
                            "admin",
                            "member"
                        ]
                    },
                    "status": {
                        "type": "string",
                        "enum": [
                            "active",
                            "removed"
                        ]
                    },
                    "avatarUrl": {
                        "type": "string",
                        "nullable": true,
                        "description": "/avatars/<id>",
                        "or null for initials": null
                    },
                    "gitlabUsername": {
                        "type": "string",
                        "nullable": true
                    },
                    "projectIds": {
                        "type": "array",
                        "items": {
                            "type": "string"
                        }
                    },
                    "extensionConnected": {
                        "type": "boolean"
                    },
                    "extensionLastReportAt": {
                        "type": "string",
                        "format": "date-time",
                        "nullable": true
                    },
                    "problems": {
                        "description": "Markers shown to admins",
                        "type": "array",
                        "items": {
                            "type": "string",
                            "enum": [
                                "gitlab_user_unknown",
                                "no_extension",
                                "no_project"
                            ]
                        }
                    }
                }
            },
            "MemberList": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "members"
                ],
                "properties": {
                    "members": {
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/Member"
                        }
                    }
                }
            },
            "MemberPatch": {
                "type": "object",
                "additionalProperties": false,
                "properties": {
                    "gitlabUsername": {
                        "type": "string",
                        "maxLength": 255,
                        "nullable": true
                    },
                    "firstName": {
                        "type": "string",
                        "minLength": 1,
                        "maxLength": 100
                    },
                    "lastName": {
                        "type": "string",
                        "minLength": 1,
                        "maxLength": 100
                    },
                    "projectIds": {
                        "type": "array",
                        "items": {
                            "type": "string"
                        }
                    },
                    "role": {
                        "type": "string",
                        "enum": [
                            "admin",
                            "member"
                        ]
                    }
                }
            },
            "Token": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "id",
                    "name",
                    "rights",
                    "createdAt",
                    "expiresAt",
                    "lastUsedAt",
                    "revokedAt",
                    "state",
                    "memberName",
                    "mine"
                ],
                "properties": {
                    "id": {
                        "type": "string"
                    },
                    "name": {
                        "type": "string"
                    },
                    "rights": {
                        "type": "array",
                        "items": {
                            "type": "string",
                            "enum": [
                                "sync",
                                "read"
                            ]
                        }
                    },
                    "createdAt": {
                        "type": "string",
                        "format": "date-time"
                    },
                    "expiresAt": {
                        "type": "string",
                        "format": "date-time"
                    },
                    "lastUsedAt": {
                        "type": "string",
                        "format": "date-time",
                        "nullable": true
                    },
                    "revokedAt": {
                        "type": "string",
                        "format": "date-time",
                        "nullable": true
                    },
                    "state": {
                        "type": "string",
                        "enum": [
                            "active",
                            "expiring",
                            "expired",
                            "revoked"
                        ]
                    },
                    "memberName": {
                        "type": "string"
                    },
                    "mine": {
                        "type": "boolean"
                    }
                }
            },
            "TokenList": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "tokens",
                    "activeCount",
                    "limit"
                ],
                "properties": {
                    "tokens": {
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/Token"
                        }
                    },
                    "activeCount": {
                        "type": "integer"
                    },
                    "limit": {
                        "type": "integer"
                    }
                }
            },
            "TokenCreate": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "name",
                    "rights"
                ],
                "properties": {
                    "name": {
                        "type": "string",
                        "minLength": 1,
                        "maxLength": 100
                    },
                    "rights": {
                        "type": "array",
                        "minItems": 1,
                        "maxItems": 2,
                        "uniqueItems": true,
                        "items": {
                            "type": "string",
                            "enum": [
                                "sync",
                                "read"
                            ]
                        }
                    },
                    "expiresInDays": {
                        "type": "integer",
                        "minimum": 1,
                        "maximum": 365
                    }
                }
            },
            "TokenCreated": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "token",
                    "secret"
                ],
                "properties": {
                    "token": {
                        "$ref": "#/components/schemas/Token"
                    },
                    "secret": {
                        "type": "string",
                        "description": "The token itself. Shown once, never stored."
                    }
                }
            },
            "TokenExclusion": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "excludedFrom"
                ],
                "properties": {
                    "excludedFrom": {
                        "type": "string",
                        "format": "date-time"
                    }
                }
            },
            "Project": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "id",
                    "gitlabPath",
                    "name",
                    "archived",
                    "memberIds",
                    "openMrCount",
                    "warnings"
                ],
                "properties": {
                    "id": {
                        "type": "string"
                    },
                    "gitlabPath": {
                        "type": "string"
                    },
                    "name": {
                        "type": "string"
                    },
                    "archived": {
                        "type": "boolean"
                    },
                    "memberIds": {
                        "type": "array",
                        "items": {
                            "type": "string"
                        }
                    },
                    "openMrCount": {
                        "type": "integer"
                    },
                    "warnings": {
                        "type": "array",
                        "items": {
                            "type": "string",
                            "enum": [
                                "fewer_than_two_members"
                            ]
                        }
                    }
                }
            },
            "ProjectList": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "projects"
                ],
                "properties": {
                    "projects": {
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/Project"
                        }
                    }
                }
            },
            "ProjectInput": {
                "type": "object",
                "additionalProperties": false,
                "properties": {
                    "gitlabPath": {
                        "type": "string",
                        "maxLength": 500
                    },
                    "url": {
                        "type": "string",
                        "maxLength": 1000,
                        "description": "The project's GitLab address, as pasted"
                    },
                    "name": {
                        "type": "string",
                        "maxLength": 255
                    }
                }
            },
            "ProjectPatch": {
                "type": "object",
                "additionalProperties": false,
                "properties": {
                    "name": {
                        "type": "string",
                        "minLength": 1,
                        "maxLength": 255
                    },
                    "archived": {
                        "type": "boolean"
                    },
                    "memberIds": {
                        "type": "array",
                        "items": {
                            "type": "string"
                        }
                    }
                }
            },
            "HolderView": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "kind",
                    "names",
                    "memberIds"
                ],
                "properties": {
                    "kind": {
                        "type": "string",
                        "enum": [
                            "author",
                            "reviewers",
                            "automation",
                            "nobody",
                            "none"
                        ]
                    },
                    "names": {
                        "type": "array",
                        "items": {
                            "type": "string"
                        }
                    },
                    "memberIds": {
                        "type": "array",
                        "items": {
                            "type": "string"
                        }
                    }
                }
            },
            "MrSummary": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "id",
                    "projectId",
                    "projectName",
                    "reference",
                    "title",
                    "webUrl",
                    "state",
                    "holder",
                    "heldWorkingMinutes",
                    "responseTargetMinutes",
                    "responseMinutesLeft",
                    "reviewStartedBy",
                    "commitment",
                    "snoozedUntil",
                    "handOffs",
                    "mine",
                    "nextAction",
                    "nudgedAt",
                    "reminderHeld",
                    "couldNotReach",
                    "urgent",
                    "answeredBy",
                    "gitlabUpdatedAt",
                    "checking",
                    "authorName",
                    "agentAuthored",
                    "draft",
                    "pipeline",
                    "changedLines",
                    "jiraKey",
                    "lastSeenAt",
                    "lastSeenBy",
                    "stale",
                    "enteredByHand",
                    "reviewerReason",
                    "nobodyEligible",
                    "allowedActions"
                ],
                "properties": {
                    "id": {
                        "type": "string"
                    },
                    "projectId": {
                        "type": "string"
                    },
                    "projectName": {
                        "type": "string"
                    },
                    "reference": {
                        "type": "string",
                        "description": "For example !124"
                    },
                    "title": {
                        "type": "string"
                    },
                    "webUrl": {
                        "type": "string"
                    },
                    "state": {
                        "type": "string",
                        "enum": [
                            "draft",
                            "automated_checks",
                            "needs_reviewer",
                            "waiting_for_review",
                            "with_author",
                            "ready_to_merge",
                            "merged",
                            "awaiting_verification",
                            "closed"
                        ]
                    },
                    "holder": {
                        "$ref": "#/components/schemas/HolderView"
                    },
                    "heldWorkingMinutes": {
                        "type": "integer",
                        "nullable": true,
                        "description": "How long the holder has held it",
                        "in working minutes": null
                    },
                    "responseTargetMinutes": {
                        "type": "integer",
                        "nullable": true,
                        "description": "The response target of the agreement version that governs this review: the one published when the review was requested (UC-03 step 4). Null when none was."
                    },
                    "responseMinutesLeft": {
                        "type": "integer",
                        "nullable": true,
                        "description": "UC-06 step 1: working minutes left on the response target while the MR waits for review, negative once it is missed. The caller's own clock when they are a reviewer; otherwise the clock of the reviewer with the most time left. Null when no response clock runs."
                    },
                    "reviewStartedBy": {
                        "type": "array",
                        "items": {
                            "type": "string"
                        },
                        "description": "UC-06 A3: first names of the reviewers who started a review in GitLab and have not submitted it. Not a response: the clock runs on."
                    },
                    "commitment": {
                        "description": "UC-07 A1: the commitment a reviewer who holds the MR made in this round. A promise, shown to the author. Null with none.",
                        "type": "object",
                        "nullable": true,
                        "additionalProperties": false,
                        "required": [
                            "by",
                            "promisedFor",
                            "mine"
                        ],
                        "properties": {
                            "by": {
                                "type": "string",
                                "description": "The reviewer's first name"
                            },
                            "promisedFor": {
                                "type": "string",
                                "format": "date-time"
                            },
                            "mine": {
                                "type": "boolean"
                            }
                        }
                    },
                    "snoozedUntil": {
                        "type": "string",
                        "format": "date-time",
                        "nullable": true,
                        "description": "UC-07 A2: until when the caller hid this MR from their own queue. Always null for everyone else."
                    },
                    "handOffs": {
                        "type": "integer",
                        "description": "UC-07 E2: how often this MR was handed off. After two, Balto stops reassigning."
                    },
                    "mine": {
                        "type": "boolean",
                        "description": "The caller wrote the MR",
                        "or is its accountable human": null
                    },
                    "nextAction": {
                        "description": "R2: for its author, the one thing that moves the MR. Null for everyone else, and when nothing is due.",
                        "type": "string",
                        "nullable": true,
                        "enum": [
                            "nudge",
                            "reassign",
                            "hand_back",
                            "merge_in_gitlab",
                            "fix_pipeline",
                            null
                        ]
                    },
                    "nudgedAt": {
                        "type": "string",
                        "format": "date-time",
                        "nullable": true,
                        "description": "UC-08 step 2: when the author nudged the reviewers who hold the MR now. Null with no nudge in this wait."
                    },
                    "reminderHeld": {
                        "type": "boolean",
                        "description": "UC-09 E2: a reminder for this MR waits because no browser has seen the MR for more than 30 minutes"
                    },
                    "couldNotReach": {
                        "type": "string",
                        "nullable": true,
                        "description": "UC-09 E1: for the author, the first name of the reviewer whom a reminder reached on no channel. Null for everyone else and when everyone was reached."
                    },
                    "urgent": {
                        "description": "UC-08 A2: the urgent mark with its reason. Visible to the team.",
                        "type": "object",
                        "nullable": true,
                        "additionalProperties": false,
                        "required": [
                            "reason"
                        ],
                        "properties": {
                            "reason": {
                                "type": "string",
                                "nullable": true,
                                "enum": [
                                    "incident",
                                    "blocks_several",
                                    null
                                ]
                            }
                        }
                    },
                    "answeredBy": {
                        "type": "array",
                        "items": {
                            "type": "string"
                        },
                        "description": "UC-10 step 1: first names of the reviewers whose answer waits on the author"
                    },
                    "gitlabUpdatedAt": {
                        "type": "string",
                        "format": "date-time",
                        "description": "When the MR last changed in GitLab, as far as Balto saw. An open card compares it to say \"Updated since you opened it\" (UC-06 E2)."
                    },
                    "checking": {
                        "type": "boolean",
                        "description": "UC-06 E3: a member asked for a fresh look less than two minutes ago and no browser has answered yet"
                    },
                    "authorName": {
                        "type": "string"
                    },
                    "agentAuthored": {
                        "type": "boolean"
                    },
                    "draft": {
                        "type": "boolean"
                    },
                    "pipeline": {
                        "type": "string",
                        "enum": [
                            "none",
                            "running",
                            "success",
                            "failed"
                        ]
                    },
                    "changedLines": {
                        "type": "integer",
                        "nullable": true
                    },
                    "jiraKey": {
                        "type": "string",
                        "nullable": true
                    },
                    "lastSeenAt": {
                        "type": "string",
                        "format": "date-time"
                    },
                    "lastSeenBy": {
                        "type": "string",
                        "nullable": true
                    },
                    "stale": {
                        "type": "boolean",
                        "description": "Last seen more than 30 minutes ago"
                    },
                    "enteredByHand": {
                        "type": "string",
                        "nullable": true,
                        "description": "UC-26: who entered the MR by hand, while no extension reads it"
                    },
                    "reviewerReason": {
                        "type": "string",
                        "nullable": true,
                        "description": "UC-05: one sentence that says why the named reviewer has this MR, worded for the caller: \"You are next.\" or \"Ben: 0 reviews today, 3 this week\". Counts are reviews assigned, never a speed. Null when nobody is named."
                    },
                    "nobodyEligible": {
                        "description": "UC-05 E1: set while the MR needs a reviewer and Balto found nobody eligible. Who is back first and when, as far as the calendar says.",
                        "type": "object",
                        "nullable": true,
                        "additionalProperties": false,
                        "required": [
                            "backFirstName",
                            "backAt"
                        ],
                        "properties": {
                            "backFirstName": {
                                "type": "string",
                                "nullable": true
                            },
                            "backAt": {
                                "type": "string",
                                "format": "date-time",
                                "nullable": true
                            }
                        }
                    },
                    "allowedActions": {
                        "description": "The actions this member may take. The client shows these and decides nothing. `step:…` for an MR entered by hand (UC-26); `review_in_gitlab` and `i_reviewed_it` for a reviewer who holds it (UC-06), with `commit`, `cant_review` and `snooze` (UC-07); `nudge`, `reassign`, `mark_urgent` and `hand_back` for its author (UC-08, UC-10); `take` (UC-06 A4, A5); `check_now` once it was last seen more than 30 minutes ago (UC-04 E3).",
                        "type": "array",
                        "items": {
                            "type": "string"
                        }
                    }
                }
            },
            "MrByHand": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "url"
                ],
                "properties": {
                    "url": {
                        "type": "string",
                        "minLength": 1,
                        "maxLength": 1000,
                        "description": "The MR's GitLab address, as pasted"
                    },
                    "title": {
                        "type": "string",
                        "maxLength": 500
                    },
                    "jiraKey": {
                        "type": "string",
                        "maxLength": 50
                    },
                    "authorId": {
                        "type": "string",
                        "description": "The member who wrote the MR. The caller by default."
                    },
                    "draft": {
                        "type": "boolean"
                    }
                }
            },
            "MrAdded": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "created",
                    "mergeRequest"
                ],
                "properties": {
                    "created": {
                        "type": "boolean",
                        "description": "False when Balto already followed the MR (UC-26 E3)"
                    },
                    "mergeRequest": {
                        "$ref": "#/components/schemas/MergeRequest"
                    }
                }
            },
            "MrStep": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "step"
                ],
                "properties": {
                    "step": {
                        "type": "string",
                        "enum": [
                            "mark_ready",
                            "mark_draft",
                            "request_review",
                            "changes_requested",
                            "approved",
                            "hand_back",
                            "merged",
                            "closed",
                            "reopened",
                            "set_title",
                            "set_jira_key"
                        ]
                    },
                    "reviewerIds": {
                        "description": "For request_review",
                        "type": "array",
                        "maxItems": 20,
                        "items": {
                            "type": "string"
                        }
                    },
                    "reviewerId": {
                        "type": "string",
                        "description": "For changes_requested and approved. The caller by default (UC-26 A4)."
                    },
                    "title": {
                        "type": "string",
                        "maxLength": 500,
                        "description": "For set_title"
                    },
                    "jiraKey": {
                        "type": "string",
                        "nullable": true,
                        "maxLength": 50,
                        "description": "For set_jira_key. Empty or null removes it."
                    }
                }
            },
            "MergeRequest": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "summary",
                    "reviewPlan",
                    "suggestSparring",
                    "round",
                    "timeline",
                    "needsOwner",
                    "authorOutsideTeam",
                    "aiFindings"
                ],
                "properties": {
                    "summary": {
                        "$ref": "#/components/schemas/MrSummary"
                    },
                    "reviewPlan": {
                        "description": "UC-05 step 1: the review plan that decides who reviews this MR - its own, its ticket's, or the lead's general sparring partner. Null with none: the next developer.",
                        "type": "object",
                        "nullable": true,
                        "additionalProperties": false,
                        "required": [
                            "id",
                            "label",
                            "mode",
                            "general",
                            "assignedAs"
                        ],
                        "properties": {
                            "id": {
                                "type": "string",
                                "nullable": true,
                                "description": "Null for a general sparring partner"
                            },
                            "label": {
                                "type": "string",
                                "nullable": true,
                                "description": "The Jira key or the plan's title"
                            },
                            "mode": {
                                "$ref": "#/components/schemas/ReviewMode"
                            },
                            "general": {
                                "type": "boolean"
                            },
                            "assignedAs": {
                                "$ref": "#/components/schemas/ReviewMode"
                            }
                        }
                    },
                    "suggestSparring": {
                        "type": "boolean",
                        "description": "UC-05 A9: ask the lead \"Name a sparring partner for this ticket?\". A prompt, never a block."
                    },
                    "round": {
                        "type": "integer"
                    },
                    "needsOwner": {
                        "type": "boolean"
                    },
                    "authorOutsideTeam": {
                        "type": "boolean"
                    },
                    "aiFindings": {
                        "description": "Counts only",
                        "type": "object",
                        "nullable": true,
                        "additionalProperties": false,
                        "required": [
                            "open",
                            "answered"
                        ],
                        "properties": {
                            "open": {
                                "type": "integer"
                            },
                            "answered": {
                                "type": "integer"
                            }
                        }
                    },
                    "timeline": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "additionalProperties": false,
                            "required": [
                                "state",
                                "holderLabel",
                                "startedAt",
                                "endedAt",
                                "workingMinutes",
                                "round"
                            ],
                            "properties": {
                                "state": {
                                    "type": "string"
                                },
                                "holderLabel": {
                                    "type": "string"
                                },
                                "startedAt": {
                                    "type": "string",
                                    "format": "date-time"
                                },
                                "endedAt": {
                                    "type": "string",
                                    "format": "date-time",
                                    "nullable": true
                                },
                                "workingMinutes": {
                                    "type": "integer"
                                },
                                "round": {
                                    "type": "integer"
                                }
                            }
                        }
                    }
                }
            },
            "Mine": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "version",
                    "generatedAt",
                    "yourMove",
                    "waitingOnOthers",
                    "drafts"
                ],
                "properties": {
                    "version": {
                        "type": "integer"
                    },
                    "generatedAt": {
                        "type": "string",
                        "format": "date-time"
                    },
                    "yourMove": {
                        "description": "MRs the caller holds. Longest held first.",
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/MrSummary"
                        }
                    },
                    "waitingOnOthers": {
                        "description": "MRs held by a reviewer, the pipeline or nobody. Past target first, then least time left.",
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/MrSummary"
                        }
                    },
                    "drafts": {
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/MrSummary"
                        }
                    }
                }
            },
            "ReassignInput": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "to"
                ],
                "properties": {
                    "to": {
                        "type": "string",
                        "description": "The member who takes the review. Must be eligible now."
                    }
                }
            },
            "UrgentInput": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "reason"
                ],
                "properties": {
                    "reason": {
                        "type": "string",
                        "enum": [
                            "incident",
                            "blocks_several"
                        ]
                    }
                }
            },
            "HandBackInput": {
                "type": "object",
                "additionalProperties": false,
                "properties": {
                    "to": {
                        "type": "string",
                        "nullable": true,
                        "description": "UC-10 A3: another eligible reviewer, allowed only while the reviewer who answered is away"
                    }
                }
            },
            "AuthorOptions": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "reassign",
                    "urgent",
                    "handBack"
                ],
                "properties": {
                    "reassign": {
                        "type": "object",
                        "additionalProperties": false,
                        "required": [
                            "current",
                            "proposed",
                            "others",
                            "notEligible"
                        ],
                        "properties": {
                            "current": {
                                "type": "array",
                                "items": {
                                    "type": "string"
                                },
                                "description": "First names of the reviewers who hold the MR now"
                            },
                            "proposed": {
                                "allOf": [
                                    {
                                        "$ref": "#/components/schemas/HandOffPerson"
                                    }
                                ],
                                "nullable": true
                            },
                            "others": {
                                "type": "array",
                                "items": {
                                    "$ref": "#/components/schemas/HandOffPerson"
                                }
                            },
                            "notEligible": {
                                "type": "array",
                                "items": {
                                    "$ref": "#/components/schemas/NotEligiblePerson"
                                }
                            }
                        }
                    },
                    "urgent": {
                        "type": "object",
                        "additionalProperties": false,
                        "required": [
                            "thisMonth"
                        ],
                        "properties": {
                            "thisMonth": {
                                "type": "integer",
                                "description": "How often the team marked an MR urgent this month"
                            }
                        }
                    },
                    "handBack": {
                        "type": "object",
                        "additionalProperties": false,
                        "required": [
                            "to",
                            "away",
                            "proposed"
                        ],
                        "properties": {
                            "to": {
                                "type": "array",
                                "items": {
                                    "type": "string"
                                },
                                "description": "First names of the reviewers the MR goes back to"
                            },
                            "away": {
                                "type": "boolean",
                                "description": "UC-10 A3: they are all on time off or a non-working day"
                            },
                            "proposed": {
                                "allOf": [
                                    {
                                        "$ref": "#/components/schemas/HandOffPerson"
                                    }
                                ],
                                "nullable": true
                            }
                        }
                    }
                }
            },
            "NotEligiblePerson": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "name",
                    "reason",
                    "offUntil"
                ],
                "properties": {
                    "name": {
                        "type": "string"
                    },
                    "reason": {
                        "type": "string",
                        "enum": [
                            "username_unknown",
                            "cannot_approve",
                            "author",
                            "excluded",
                            "off",
                            "time_off_soon",
                            "at_capacity",
                            "open_review_limit"
                        ]
                    },
                    "offUntil": {
                        "type": "string",
                        "format": "date-time",
                        "nullable": true,
                        "description": "When the person is back. Never why they are off."
                    }
                }
            },
            "CommitInput": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "choice"
                ],
                "properties": {
                    "choice": {
                        "$ref": "#/components/schemas/CommitChoice"
                    }
                }
            },
            "CommitChoice": {
                "type": "string",
                "enum": [
                    "within_1_hour",
                    "end_of_day",
                    "tomorrow_morning"
                ]
            },
            "HandOffInput": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "to"
                ],
                "properties": {
                    "to": {
                        "type": "string",
                        "nullable": true,
                        "description": "The member who takes the review. Null returns the MR to \"Needs reviewer\", which is allowed only when nobody is eligible (E1)."
                    },
                    "reason": {
                        "type": "string",
                        "nullable": true,
                        "enum": [
                            "no_capacity",
                            "wrong_person",
                            "away",
                            null
                        ],
                        "description": "Optional. \"wrong_person\" excludes the reviewer from this MR (A3)."
                    }
                }
            },
            "HandOffPerson": {
                "description": "Someone the review can be handed to. The counts are reviews assigned, never a speed.",
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "memberId",
                    "name",
                    "workingNow",
                    "assignedToday",
                    "assignedLastFiveWorkingDays"
                ],
                "properties": {
                    "memberId": {
                        "type": "string"
                    },
                    "name": {
                        "type": "string"
                    },
                    "workingNow": {
                        "type": "boolean"
                    },
                    "assignedToday": {
                        "type": "integer"
                    },
                    "assignedLastFiveWorkingDays": {
                        "type": "integer"
                    }
                }
            },
            "ReviewOptions": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "commit",
                    "handOff",
                    "snoozeUntil"
                ],
                "properties": {
                    "commit": {
                        "type": "object",
                        "additionalProperties": false,
                        "required": [
                            "made",
                            "choices"
                        ],
                        "properties": {
                            "made": {
                                "description": "The caller's commitment in this round. With one, no further choice is offered.",
                                "type": "object",
                                "nullable": true,
                                "additionalProperties": false,
                                "required": [
                                    "promisedFor"
                                ],
                                "properties": {
                                    "promisedFor": {
                                        "type": "string",
                                        "format": "date-time"
                                    }
                                }
                            },
                            "choices": {
                                "type": "array",
                                "items": {
                                    "type": "object",
                                    "additionalProperties": false,
                                    "required": [
                                        "choice",
                                        "promisedFor"
                                    ],
                                    "properties": {
                                        "choice": {
                                            "$ref": "#/components/schemas/CommitChoice"
                                        },
                                        "promisedFor": {
                                            "type": "string",
                                            "format": "date-time",
                                            "description": "The moment the choice means",
                                            "in the caller's working hours": null
                                        }
                                    }
                                }
                            }
                        }
                    },
                    "handOff": {
                        "type": "object",
                        "additionalProperties": false,
                        "required": [
                            "handOffs",
                            "stopped",
                            "proposed",
                            "others",
                            "notEligible",
                            "canReturn",
                            "sparringOn"
                        ],
                        "properties": {
                            "handOffs": {
                                "type": "integer"
                            },
                            "stopped": {
                                "type": "boolean",
                                "description": "UC-07 E2: handed off twice. Balto stopped reassigning."
                            },
                            "proposed": {
                                "allOf": [
                                    {
                                        "$ref": "#/components/schemas/HandOffPerson"
                                    }
                                ],
                                "nullable": true
                            },
                            "others": {
                                "description": "The other eligible people, by name",
                                "type": "array",
                                "items": {
                                    "$ref": "#/components/schemas/HandOffPerson"
                                }
                            },
                            "notEligible": {
                                "type": "array",
                                "items": {
                                    "$ref": "#/components/schemas/NotEligiblePerson"
                                }
                            },
                            "canReturn": {
                                "type": "boolean",
                                "description": "UC-07 E1: nobody else is eligible, so the MR may be returned to \"Needs reviewer\""
                            },
                            "sparringOn": {
                                "type": "string",
                                "nullable": true,
                                "description": "UC-07 A4: the ticket the caller is sparring partner on. The hand-off is for this MR only."
                            }
                        }
                    },
                    "snoozeUntil": {
                        "type": "string",
                        "format": "date-time",
                        "nullable": true,
                        "description": "UC-07 A2: the caller's next review window. Null without review windows."
                    }
                }
            },
            "Queue": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "version",
                    "generatedAt",
                    "waiting",
                    "snoozed",
                    "needsReviewer",
                    "pastTarget"
                ],
                "properties": {
                    "version": {
                        "type": "integer"
                    },
                    "generatedAt": {
                        "type": "string",
                        "format": "date-time"
                    },
                    "waiting": {
                        "description": "MRs where the caller is a reviewer whose response is needed. Least time left on the response target first.",
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/MrSummary"
                        }
                    },
                    "snoozed": {
                        "description": "UC-07 A2: MRs the caller hid until their next review window. The response clock runs on.",
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/MrSummary"
                        }
                    },
                    "needsReviewer": {
                        "description": "UC-06 A4: MRs with no named reviewer, in the caller's projects. Longest unowned first.",
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/MrSummary"
                        }
                    },
                    "pastTarget": {
                        "description": "UC-06 A5: MRs of the team whose reviewer missed the response target, without the caller's own. Oldest first.",
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/MrSummary"
                        }
                    }
                }
            },
            "Home": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "version",
                    "generatedAt",
                    "open",
                    "drafts",
                    "counts",
                    "setup"
                ],
                "properties": {
                    "version": {
                        "type": "integer"
                    },
                    "generatedAt": {
                        "type": "string",
                        "format": "date-time"
                    },
                    "open": {
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/MrSummary"
                        }
                    },
                    "drafts": {
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/MrSummary"
                        }
                    },
                    "counts": {
                        "type": "object",
                        "additionalProperties": false,
                        "required": [
                            "open",
                            "stale"
                        ],
                        "properties": {
                            "open": {
                                "type": "integer"
                            },
                            "stale": {
                                "type": "integer"
                            }
                        }
                    },
                    "setup": {
                        "description": "What is still missing before MRs can appear",
                        "type": "object",
                        "additionalProperties": false,
                        "required": [
                            "hasGitlabUrl",
                            "hasProject",
                            "hasToken"
                        ],
                        "properties": {
                            "hasGitlabUrl": {
                                "type": "boolean"
                            },
                            "hasProject": {
                                "type": "boolean"
                            },
                            "hasToken": {
                                "type": "boolean"
                            }
                        }
                    }
                }
            },
            "Changes": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "version",
                    "changed"
                ],
                "properties": {
                    "version": {
                        "type": "integer"
                    },
                    "changed": {
                        "type": "boolean"
                    }
                }
            },
            "Attention": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "needsOwner",
                    "authorsOutsideTeam",
                    "nobodyEligible",
                    "handedOffTwice",
                    "memberProblems",
                    "readerReports",
                    "joinRequests",
                    "nobodyToReview"
                ],
                "properties": {
                    "handedOffTwice": {
                        "description": "UC-07 E2: MRs handed off twice that still wait for a review. Balto stopped reassigning them.",
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/MrSummary"
                        }
                    },
                    "nobodyEligible": {
                        "description": "UC-05 E1: MRs that need a reviewer and for which nobody is eligible",
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/MrSummary"
                        }
                    },
                    "needsOwner": {
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/MrSummary"
                        }
                    },
                    "authorsOutsideTeam": {
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/MrSummary"
                        }
                    },
                    "memberProblems": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "additionalProperties": false,
                            "required": [
                                "memberId",
                                "name",
                                "problems"
                            ],
                            "properties": {
                                "memberId": {
                                    "type": "string"
                                },
                                "name": {
                                    "type": "string"
                                },
                                "problems": {
                                    "type": "array",
                                    "items": {
                                        "type": "string"
                                    }
                                }
                            }
                        }
                    },
                    "readerReports": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "additionalProperties": false,
                            "required": [
                                "gitlabVersion",
                                "readerVersion",
                                "detail",
                                "reportedAt"
                            ],
                            "properties": {
                                "gitlabVersion": {
                                    "type": "string",
                                    "nullable": true
                                },
                                "readerVersion": {
                                    "type": "string"
                                },
                                "detail": {
                                    "type": "string"
                                },
                                "reportedAt": {
                                    "type": "string",
                                    "format": "date-time"
                                }
                            }
                        }
                    },
                    "joinRequests": {
                        "type": "integer"
                    },
                    "nobodyToReview": {
                        "description": "Days in the next two weeks on which a project has nobody who can review (UC-12 E1)",
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/ThinCover"
                        }
                    }
                }
            },
            "Baseline": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "mrCount",
                    "enoughData",
                    "incompleteCount",
                    "historyImport",
                    "weeks",
                    "whereTimeWent",
                    "slowest"
                ],
                "properties": {
                    "historyImport": {
                        "description": "Null when no import was started. While one runs, the baseline is partial (UC-13 E3, UC-01 E7).",
                        "type": "object",
                        "nullable": true,
                        "additionalProperties": false,
                        "required": [
                            "percent",
                            "done"
                        ],
                        "properties": {
                            "percent": {
                                "type": "integer",
                                "minimum": 0,
                                "maximum": 100,
                                "nullable": true
                            },
                            "done": {
                                "type": "boolean"
                            }
                        }
                    },
                    "mrCount": {
                        "type": "integer"
                    },
                    "enoughData": {
                        "type": "boolean",
                        "description": "False under 20 MRs; then no percentiles are returned"
                    },
                    "incompleteCount": {
                        "type": "integer"
                    },
                    "weeks": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "additionalProperties": false,
                            "required": [
                                "weekStart",
                                "mrCount",
                                "partial",
                                "speed",
                                "health"
                            ],
                            "properties": {
                                "weekStart": {
                                    "type": "string"
                                },
                                "mrCount": {
                                    "type": "integer"
                                },
                                "partial": {
                                    "type": "boolean"
                                },
                                "speed": {
                                    "type": "object",
                                    "nullable": true,
                                    "additionalProperties": false,
                                    "required": [
                                        "firstResponseP75",
                                        "firstResponseP90",
                                        "timeInReviewP75",
                                        "timeInReviewP90",
                                        "shareOver24h"
                                    ],
                                    "properties": {
                                        "firstResponseP75": {
                                            "type": "integer",
                                            "nullable": true
                                        },
                                        "firstResponseP90": {
                                            "type": "integer",
                                            "nullable": true
                                        },
                                        "timeInReviewP75": {
                                            "type": "integer",
                                            "nullable": true
                                        },
                                        "timeInReviewP90": {
                                            "type": "integer",
                                            "nullable": true
                                        },
                                        "shareOver24h": {
                                            "type": "number"
                                        }
                                    }
                                },
                                "health": {
                                    "description": "Shown beside every speed number (constitution article 6)",
                                    "type": "object",
                                    "additionalProperties": false,
                                    "required": [
                                        "approvalsWithoutComments",
                                        "approvalsWithinAMinute"
                                    ],
                                    "properties": {
                                        "approvalsWithoutComments": {
                                            "type": "integer"
                                        },
                                        "approvalsWithinAMinute": {
                                            "type": "integer"
                                        }
                                    }
                                }
                            }
                        }
                    },
                    "whereTimeWent": {
                        "type": "object",
                        "additionalProperties": false,
                        "required": [
                            "reviewer",
                            "author",
                            "pipeline",
                            "nobody"
                        ],
                        "properties": {
                            "reviewer": {
                                "type": "integer"
                            },
                            "author": {
                                "type": "integer"
                            },
                            "pipeline": {
                                "type": "integer"
                            },
                            "nobody": {
                                "type": "integer"
                            }
                        }
                    },
                    "slowest": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "additionalProperties": false,
                            "required": [
                                "id",
                                "reference",
                                "title",
                                "projectName",
                                "timeInReviewMinutes",
                                "waitedOver24h"
                            ],
                            "properties": {
                                "id": {
                                    "type": "string"
                                },
                                "reference": {
                                    "type": "string"
                                },
                                "title": {
                                    "type": "string"
                                },
                                "projectName": {
                                    "type": "string"
                                },
                                "timeInReviewMinutes": {
                                    "type": "integer"
                                },
                                "waitedOver24h": {
                                    "type": "boolean"
                                }
                            }
                        }
                    }
                }
            },
            "LocalTime": {
                "description": "A wall-clock time in Bern time",
                "type": "string",
                "pattern": "^([01][0-9]|2[0-3]):[0-5][0-9]$"
            },
            "DayHours": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "from",
                    "to"
                ],
                "properties": {
                    "from": {
                        "$ref": "#/components/schemas/LocalTime"
                    },
                    "to": {
                        "$ref": "#/components/schemas/LocalTime"
                    }
                }
            },
            "WorkingPattern": {
                "description": "The days a member works for this team and the hours on each, in Bern time. A missing day is not worked.",
                "type": "object",
                "additionalProperties": false,
                "properties": {
                    "mon": {
                        "$ref": "#/components/schemas/DayHours"
                    },
                    "tue": {
                        "$ref": "#/components/schemas/DayHours"
                    },
                    "wed": {
                        "$ref": "#/components/schemas/DayHours"
                    },
                    "thu": {
                        "$ref": "#/components/schemas/DayHours"
                    },
                    "fri": {
                        "$ref": "#/components/schemas/DayHours"
                    },
                    "sat": {
                        "$ref": "#/components/schemas/DayHours"
                    },
                    "sun": {
                        "$ref": "#/components/schemas/DayHours"
                    }
                }
            },
            "ScheduleInput": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "pattern",
                    "reviewWindows"
                ],
                "properties": {
                    "pattern": {
                        "$ref": "#/components/schemas/WorkingPattern"
                    },
                    "reviewWindows": {
                        "type": "array",
                        "maxItems": 6,
                        "items": {
                            "$ref": "#/components/schemas/LocalTime"
                        }
                    }
                }
            },
            "DayCell": {
                "description": "One day for one person. Never says why someone is off.",
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "day",
                    "kind"
                ],
                "properties": {
                    "day": {
                        "type": "string",
                        "format": "date"
                    },
                    "kind": {
                        "type": "string",
                        "enum": [
                            "working",
                            "part_time_off",
                            "time_off",
                            "holiday",
                            "not_working"
                        ]
                    },
                    "from": {
                        "$ref": "#/components/schemas/LocalTime"
                    },
                    "to": {
                        "$ref": "#/components/schemas/LocalTime"
                    },
                    "offFrom": {
                        "$ref": "#/components/schemas/LocalTime"
                    },
                    "offTo": {
                        "$ref": "#/components/schemas/LocalTime"
                    },
                    "holidayName": {
                        "type": "string"
                    }
                }
            },
            "TimeOffInput": {
                "description": "Whole days when no times are given; part of a day when they are.",
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "startDate",
                    "endDate"
                ],
                "properties": {
                    "startDate": {
                        "type": "string",
                        "format": "date"
                    },
                    "endDate": {
                        "type": "string",
                        "format": "date"
                    },
                    "startTime": {
                        "type": "string",
                        "nullable": true,
                        "pattern": "^([01][0-9]|2[0-3]):[0-5][0-9]$"
                    },
                    "endTime": {
                        "type": "string",
                        "nullable": true,
                        "pattern": "^([01][0-9]|2[0-3]):[0-5][0-9]$"
                    },
                    "privateNote": {
                        "type": "string",
                        "maxLength": 200,
                        "nullable": true,
                        "description": "The reason. Returned to its owner only."
                    }
                }
            },
            "TimeOffPreviewInput": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "startDate",
                    "endDate"
                ],
                "properties": {
                    "startDate": {
                        "type": "string",
                        "format": "date"
                    },
                    "endDate": {
                        "type": "string",
                        "format": "date"
                    },
                    "startTime": {
                        "type": "string",
                        "nullable": true,
                        "pattern": "^([01][0-9]|2[0-3]):[0-5][0-9]$"
                    },
                    "endTime": {
                        "type": "string",
                        "nullable": true,
                        "pattern": "^([01][0-9]|2[0-3]):[0-5][0-9]$"
                    },
                    "replacing": {
                        "type": "string",
                        "nullable": true,
                        "description": "The entry being changed",
                        "left out of the effect": null
                    },
                    "fromNow": {
                        "type": "boolean",
                        "description": "Away now (UC-12 A2): the entry starts at this moment, not at the start of the first day"
                    }
                }
            },
            "TimeOffEntry": {
                "description": "One of the caller's own entries. The private note is never returned to anyone else.",
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "id",
                    "startsAt",
                    "endsAt",
                    "startDate",
                    "endDate",
                    "startTime",
                    "endTime",
                    "workingDays",
                    "privateNote"
                ],
                "properties": {
                    "id": {
                        "type": "string"
                    },
                    "startsAt": {
                        "type": "string",
                        "format": "date-time"
                    },
                    "endsAt": {
                        "type": "string",
                        "format": "date-time"
                    },
                    "startDate": {
                        "type": "string",
                        "format": "date"
                    },
                    "endDate": {
                        "type": "string",
                        "format": "date"
                    },
                    "startTime": {
                        "type": "string",
                        "nullable": true
                    },
                    "endTime": {
                        "type": "string",
                        "nullable": true
                    },
                    "workingDays": {
                        "type": "integer"
                    },
                    "privateNote": {
                        "type": "string",
                        "nullable": true
                    }
                }
            },
            "TimeOffSaved": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "entry",
                    "mergedWith",
                    "recomputed"
                ],
                "properties": {
                    "entry": {
                        "$ref": "#/components/schemas/TimeOffEntry"
                    },
                    "mergedWith": {
                        "description": "The first days of the entries it was merged with (UC-12 E2)",
                        "type": "array",
                        "items": {
                            "type": "string",
                            "format": "date"
                        }
                    },
                    "recomputed": {
                        "description": "True when the entry reached into the past and clocks were recomputed (UC-12 A6)",
                        "type": "boolean"
                    }
                }
            },
            "ThinCover": {
                "description": "A day on which a project has fewer than two people who can review",
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "projectId",
                    "projectName",
                    "day",
                    "reviewers"
                ],
                "properties": {
                    "projectId": {
                        "type": "string"
                    },
                    "projectName": {
                        "type": "string"
                    },
                    "day": {
                        "type": "string",
                        "format": "date"
                    },
                    "reviewers": {
                        "type": "integer"
                    }
                }
            },
            "TimeOffPreview": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "workingDays",
                    "backfill",
                    "mergesWith",
                    "heldReviews",
                    "sparringTickets",
                    "thinCover",
                    "backAt"
                ],
                "properties": {
                    "workingDays": {
                        "type": "integer"
                    },
                    "backAt": {
                        "type": "string",
                        "format": "date-time",
                        "nullable": true,
                        "description": "The first working moment after the entry"
                    },
                    "backfill": {
                        "description": "The entry starts in the past. Clocks are recomputed; reminders already sent stay sent (UC-12 A6).",
                        "type": "boolean"
                    },
                    "mergesWith": {
                        "type": "array",
                        "items": {
                            "type": "string",
                            "format": "date"
                        }
                    },
                    "heldReviews": {
                        "description": "Reviews the member holds (UC-12 step 4)",
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/MrSummary"
                        }
                    },
                    "sparringTickets": {
                        "description": "Jira keys of tickets the member is sparring partner on (UC-12 step 4, from UC-22)",
                        "type": "array",
                        "items": {
                            "type": "string"
                        }
                    },
                    "thinCover": {
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/ThinCover"
                        }
                    }
                }
            },
            "AwayInput": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "until"
                ],
                "properties": {
                    "until": {
                        "type": "string",
                        "format": "date",
                        "description": "The last day away"
                    },
                    "privateNote": {
                        "type": "string",
                        "maxLength": 200,
                        "nullable": true
                    }
                }
            },
            "CapacityInput": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "atCapacity"
                ],
                "properties": {
                    "atCapacity": {
                        "type": "boolean"
                    }
                }
            },
            "Availability": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "kind",
                    "atCapacitySince",
                    "awayUntil",
                    "backAt",
                    "currentTimeOffId",
                    "today",
                    "nextTimeOff",
                    "confirmCapacity"
                ],
                "properties": {
                    "kind": {
                        "type": "string",
                        "enum": [
                            "available",
                            "at_capacity",
                            "away"
                        ]
                    },
                    "atCapacitySince": {
                        "type": "string",
                        "format": "date-time",
                        "nullable": true
                    },
                    "awayUntil": {
                        "type": "string",
                        "format": "date",
                        "nullable": true,
                        "description": "The last day away"
                    },
                    "backAt": {
                        "type": "string",
                        "format": "date-time",
                        "nullable": true,
                        "description": "The first working moment after being away"
                    },
                    "currentTimeOffId": {
                        "type": "string",
                        "nullable": true,
                        "description": "The entry running now",
                        "which \"I am back\" ends": null
                    },
                    "today": {
                        "$ref": "#/components/schemas/DayCell"
                    },
                    "nextTimeOff": {
                        "type": "object",
                        "nullable": true,
                        "additionalProperties": false,
                        "required": [
                            "startDate",
                            "endDate"
                        ],
                        "properties": {
                            "startDate": {
                                "type": "string",
                                "format": "date"
                            },
                            "endDate": {
                                "type": "string",
                                "format": "date"
                            }
                        }
                    },
                    "confirmCapacity": {
                        "description": "At capacity for more than 5 working days without confirming (UC-12 E3)",
                        "type": "boolean"
                    }
                }
            },
            "Holiday": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "day",
                    "name"
                ],
                "properties": {
                    "day": {
                        "type": "string",
                        "format": "date"
                    },
                    "name": {
                        "type": "string"
                    }
                }
            },
            "HolidayInput": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "name"
                ],
                "properties": {
                    "name": {
                        "type": "string",
                        "minLength": 1,
                        "maxLength": 100
                    }
                }
            },
            "HolidayList": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "holidays"
                ],
                "properties": {
                    "holidays": {
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/Holiday"
                        }
                    }
                }
            },
            "MyCalendar": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "pattern",
                    "reviewWindows",
                    "maxReviewWindows",
                    "timeOff",
                    "holidays",
                    "days",
                    "earliestStart",
                    "availability"
                ],
                "properties": {
                    "pattern": {
                        "$ref": "#/components/schemas/WorkingPattern"
                    },
                    "reviewWindows": {
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/LocalTime"
                        }
                    },
                    "maxReviewWindows": {
                        "type": "integer"
                    },
                    "timeOff": {
                        "description": "Entries that have not ended, and those of the last 30 days",
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/TimeOffEntry"
                        }
                    },
                    "holidays": {
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/Holiday"
                        }
                    },
                    "days": {
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/DayCell"
                        }
                    },
                    "earliestStart": {
                        "description": "The first day time off may start on (UC-12 A6)",
                        "type": "string",
                        "format": "date"
                    },
                    "availability": {
                        "$ref": "#/components/schemas/Availability"
                    }
                }
            },
            "TeamCalendar": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "days",
                    "people",
                    "projects",
                    "holidays"
                ],
                "properties": {
                    "days": {
                        "type": "array",
                        "items": {
                            "type": "string",
                            "format": "date"
                        }
                    },
                    "people": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "additionalProperties": false,
                            "required": [
                                "memberId",
                                "name",
                                "isMe",
                                "cells"
                            ],
                            "properties": {
                                "memberId": {
                                    "type": "string"
                                },
                                "name": {
                                    "type": "string"
                                },
                                "isMe": {
                                    "type": "boolean"
                                },
                                "cells": {
                                    "type": "array",
                                    "items": {
                                        "$ref": "#/components/schemas/DayCell"
                                    }
                                }
                            }
                        }
                    },
                    "projects": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "additionalProperties": false,
                            "required": [
                                "projectId",
                                "name",
                                "reviewers",
                                "fewReviewers"
                            ],
                            "properties": {
                                "projectId": {
                                    "type": "string"
                                },
                                "name": {
                                    "type": "string"
                                },
                                "reviewers": {
                                    "description": "For each day, how many allocated members can review",
                                    "type": "array",
                                    "items": {
                                        "type": "integer"
                                    }
                                },
                                "fewReviewers": {
                                    "description": "For each day, true when fewer than two can review on a day that is not a team holiday (UC-12 step 6, E1)",
                                    "type": "array",
                                    "items": {
                                        "type": "boolean"
                                    }
                                }
                            }
                        }
                    },
                    "holidays": {
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/Holiday"
                        }
                    }
                }
            },
            "AgreementValues": {
                "description": "The values of the working agreement (UC-03 step 1). Durations are working minutes. Their ranges are checked by Balto and come with the agreement.",
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "responseTargetMinutes",
                    "escalationBufferMinutes",
                    "dailyReminderCap",
                    "sparringTicketLimit",
                    "sparringHintLines",
                    "openReviewLimit",
                    "authorOpenMrLimit",
                    "digestTime",
                    "preWeekendCheckTime",
                    "projectResponseTargets"
                ],
                "properties": {
                    "responseTargetMinutes": {
                        "type": "integer"
                    },
                    "escalationBufferMinutes": {
                        "type": "integer"
                    },
                    "dailyReminderCap": {
                        "type": "integer"
                    },
                    "sparringTicketLimit": {
                        "type": "integer"
                    },
                    "sparringHintLines": {
                        "type": "integer"
                    },
                    "openReviewLimit": {
                        "type": "integer"
                    },
                    "authorOpenMrLimit": {
                        "type": "integer",
                        "nullable": true,
                        "description": "UC-03 A1: off when null"
                    },
                    "digestTime": {
                        "type": "string",
                        "description": "HH:MM in Bern time"
                    },
                    "preWeekendCheckTime": {
                        "type": "string",
                        "description": "HH:MM in Bern time, on the last working day of the week"
                    },
                    "projectResponseTargets": {
                        "description": "UC-03 A2: a project with its own response target",
                        "type": "array",
                        "maxItems": 200,
                        "items": {
                            "type": "object",
                            "additionalProperties": false,
                            "required": [
                                "projectId",
                                "responseTargetMinutes"
                            ],
                            "properties": {
                                "projectId": {
                                    "type": "string"
                                },
                                "responseTargetMinutes": {
                                    "type": "integer"
                                }
                            }
                        }
                    }
                }
            },
            "AgreementRange": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "min",
                    "max"
                ],
                "properties": {
                    "min": {
                        "type": "integer"
                    },
                    "max": {
                        "type": "integer"
                    }
                }
            },
            "AgreementChange": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "field",
                    "projectName",
                    "from",
                    "to"
                ],
                "properties": {
                    "field": {
                        "type": "string",
                        "enum": [
                            "responseTargetMinutes",
                            "escalationBufferMinutes",
                            "dailyReminderCap",
                            "sparringTicketLimit",
                            "sparringHintLines",
                            "openReviewLimit",
                            "authorOpenMrLimit",
                            "digestTime",
                            "preWeekendCheckTime",
                            "projectResponseTarget"
                        ]
                    },
                    "projectName": {
                        "type": "string",
                        "nullable": true,
                        "description": "Set for a per-project response target"
                    },
                    "from": {
                        "type": "string",
                        "nullable": true,
                        "description": "The value before",
                        "as text. Null when there was none.": null
                    },
                    "to": {
                        "type": "string",
                        "nullable": true
                    }
                }
            },
            "AgreementVersion": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "version",
                    "publishedAt",
                    "publishedBy",
                    "values",
                    "changes"
                ],
                "properties": {
                    "version": {
                        "type": "integer"
                    },
                    "publishedAt": {
                        "type": "string",
                        "format": "date-time"
                    },
                    "publishedBy": {
                        "type": "string",
                        "description": "The admin's name"
                    },
                    "values": {
                        "$ref": "#/components/schemas/AgreementValues"
                    },
                    "changes": {
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/AgreementChange"
                        }
                    }
                }
            },
            "AgreementPreview": {
                "description": "The effect of the values against the last 30 days (UC-03 step 2). Team numbers only.",
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "reviews",
                    "enoughHistory",
                    "shareMet",
                    "shareMetNow",
                    "remindersPerDay",
                    "remindersPerDayNow",
                    "nobodyEligible"
                ],
                "properties": {
                    "reviews": {
                        "type": "integer",
                        "description": "Reviews with a first response in the last 30 days"
                    },
                    "enoughHistory": {
                        "type": "boolean"
                    },
                    "shareMet": {
                        "type": "number",
                        "nullable": true,
                        "description": "The share of reviews that would have met the target",
                        "0 to 1": null
                    },
                    "shareMetNow": {
                        "type": "number",
                        "nullable": true,
                        "description": "The same with the published version. Null when none is published."
                    },
                    "remindersPerDay": {
                        "type": "number",
                        "nullable": true
                    },
                    "remindersPerDayNow": {
                        "type": "number",
                        "nullable": true
                    },
                    "nobodyEligible": {
                        "type": "string",
                        "nullable": true,
                        "description": "UC-03 E2: the rule that leaves nobody eligible, as a sentence"
                    }
                }
            },
            "Agreement": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "current",
                    "draft",
                    "values",
                    "defaults",
                    "ranges",
                    "canEdit",
                    "memberCount",
                    "projects",
                    "changes",
                    "preview"
                ],
                "properties": {
                    "current": {
                        "nullable": true,
                        "allOf": [
                            {
                                "$ref": "#/components/schemas/AgreementVersion"
                            }
                        ]
                    },
                    "draft": {
                        "type": "object",
                        "nullable": true,
                        "additionalProperties": false,
                        "required": [
                            "by",
                            "since",
                            "mine"
                        ],
                        "properties": {
                            "by": {
                                "type": "string",
                                "description": "The admin who is editing"
                            },
                            "since": {
                                "type": "string",
                                "format": "date-time"
                            },
                            "mine": {
                                "type": "boolean"
                            }
                        }
                    },
                    "values": {
                        "description": "What the screen shows - the draft, else the published version, else the defaults.",
                        "allOf": [
                            {
                                "$ref": "#/components/schemas/AgreementValues"
                            }
                        ]
                    },
                    "defaults": {
                        "$ref": "#/components/schemas/AgreementValues"
                    },
                    "ranges": {
                        "description": "The allowed range of each number, shown under its field (UC-03 E1)",
                        "type": "object",
                        "additionalProperties": false,
                        "required": [
                            "responseTargetMinutes",
                            "escalationBufferMinutes",
                            "dailyReminderCap",
                            "sparringTicketLimit",
                            "sparringHintLines",
                            "openReviewLimit",
                            "authorOpenMrLimit"
                        ],
                        "properties": {
                            "responseTargetMinutes": {
                                "$ref": "#/components/schemas/AgreementRange"
                            },
                            "escalationBufferMinutes": {
                                "$ref": "#/components/schemas/AgreementRange"
                            },
                            "dailyReminderCap": {
                                "$ref": "#/components/schemas/AgreementRange"
                            },
                            "sparringTicketLimit": {
                                "$ref": "#/components/schemas/AgreementRange"
                            },
                            "sparringHintLines": {
                                "$ref": "#/components/schemas/AgreementRange"
                            },
                            "openReviewLimit": {
                                "$ref": "#/components/schemas/AgreementRange"
                            },
                            "authorOpenMrLimit": {
                                "$ref": "#/components/schemas/AgreementRange"
                            }
                        }
                    },
                    "canEdit": {
                        "type": "boolean",
                        "description": "An admin",
                        "and no other admin holds a draft": null
                    },
                    "memberCount": {
                        "type": "integer",
                        "description": "The active members a published version is told to"
                    },
                    "projects": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "additionalProperties": false,
                            "required": [
                                "id",
                                "name"
                            ],
                            "properties": {
                                "id": {
                                    "type": "string"
                                },
                                "name": {
                                    "type": "string"
                                }
                            }
                        }
                    },
                    "changes": {
                        "description": "The draft against the published version",
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/AgreementChange"
                        }
                    },
                    "preview": {
                        "$ref": "#/components/schemas/AgreementPreview"
                    }
                }
            },
            "AgreementHistory": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "versions"
                ],
                "properties": {
                    "versions": {
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/AgreementVersion"
                        }
                    }
                }
            },
            "ReviewMode": {
                "type": "string",
                "enum": [
                    "sparring",
                    "pool",
                    "anyone"
                ]
            },
            "PlanPersonInput": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "memberId"
                ],
                "properties": {
                    "memberId": {
                        "type": "string"
                    },
                    "standInFor": {
                        "type": "string",
                        "nullable": true,
                        "description": "UC-22 A4: the partner this person covers"
                    },
                    "standInUntil": {
                        "type": "string",
                        "format": "date",
                        "nullable": true,
                        "description": "The last day of the stand-in"
                    }
                }
            },
            "ReviewPlanChange": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "mode",
                    "people"
                ],
                "properties": {
                    "mode": {
                        "$ref": "#/components/schemas/ReviewMode"
                    },
                    "everyPartnerReviews": {
                        "type": "boolean"
                    },
                    "people": {
                        "type": "array",
                        "maxItems": 20,
                        "items": {
                            "$ref": "#/components/schemas/PlanPersonInput"
                        }
                    }
                }
            },
            "ReviewPlanInput": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "projectId",
                    "mode",
                    "people"
                ],
                "properties": {
                    "projectId": {
                        "type": "string"
                    },
                    "jiraKey": {
                        "type": "string",
                        "maxLength": 50,
                        "nullable": true
                    },
                    "title": {
                        "type": "string",
                        "maxLength": 120,
                        "nullable": true,
                        "description": "UC-22 A5: for work without a Jira key"
                    },
                    "mergeRequestId": {
                        "type": "string",
                        "nullable": true,
                        "description": "UC-22 A3: a plan for this MR only"
                    },
                    "mode": {
                        "$ref": "#/components/schemas/ReviewMode"
                    },
                    "everyPartnerReviews": {
                        "type": "boolean"
                    },
                    "people": {
                        "type": "array",
                        "maxItems": 20,
                        "items": {
                            "$ref": "#/components/schemas/PlanPersonInput"
                        }
                    }
                }
            },
            "PlanAnswer": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "accept"
                ],
                "properties": {
                    "accept": {
                        "type": "boolean"
                    }
                }
            },
            "MrPlanInput": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "planId"
                ],
                "properties": {
                    "planId": {
                        "type": "string",
                        "nullable": true
                    }
                }
            },
            "PlanAnswerState": {
                "type": "string",
                "enum": [
                    "asked",
                    "no_answer",
                    "accepted",
                    "declined",
                    "not_asked"
                ]
            },
            "ReviewPlan": {
                "description": "A review plan as its team sees it. Who reviews, never how fast.",
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "id",
                    "projectId",
                    "projectName",
                    "jiraKey",
                    "title",
                    "label",
                    "scope",
                    "mergeRequestId",
                    "lead",
                    "mode",
                    "everyPartnerReviews",
                    "people",
                    "removed",
                    "status",
                    "startedAt",
                    "endedAt",
                    "assignedAs",
                    "proposedNext",
                    "openMrs",
                    "myRole",
                    "myAnswer",
                    "canEdit"
                ],
                "properties": {
                    "id": {
                        "type": "string"
                    },
                    "projectId": {
                        "type": "string"
                    },
                    "projectName": {
                        "type": "string"
                    },
                    "jiraKey": {
                        "type": "string",
                        "nullable": true
                    },
                    "title": {
                        "type": "string",
                        "nullable": true
                    },
                    "label": {
                        "type": "string",
                        "description": "The Jira key, the title, or the reference of the one MR"
                    },
                    "scope": {
                        "type": "string",
                        "enum": [
                            "ticket",
                            "merge_request"
                        ]
                    },
                    "mergeRequestId": {
                        "type": "string",
                        "nullable": true
                    },
                    "lead": {
                        "type": "object",
                        "additionalProperties": false,
                        "required": [
                            "memberId",
                            "name"
                        ],
                        "properties": {
                            "memberId": {
                                "type": "string"
                            },
                            "name": {
                                "type": "string"
                            }
                        }
                    },
                    "mode": {
                        "$ref": "#/components/schemas/ReviewMode"
                    },
                    "everyPartnerReviews": {
                        "type": "boolean"
                    },
                    "people": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "additionalProperties": false,
                            "required": [
                                "memberId",
                                "name",
                                "answer",
                                "askedAt",
                                "offUntil",
                                "standInForName",
                                "standInUntil"
                            ],
                            "properties": {
                                "memberId": {
                                    "type": "string"
                                },
                                "name": {
                                    "type": "string"
                                },
                                "answer": {
                                    "$ref": "#/components/schemas/PlanAnswerState"
                                },
                                "askedAt": {
                                    "type": "string",
                                    "format": "date-time"
                                },
                                "offUntil": {
                                    "type": "string",
                                    "format": "date-time",
                                    "nullable": true,
                                    "description": "When they are back. Never the reason."
                                },
                                "standInForName": {
                                    "type": "string",
                                    "nullable": true
                                },
                                "standInUntil": {
                                    "type": "string",
                                    "format": "date",
                                    "nullable": true
                                }
                            }
                        }
                    },
                    "removed": {
                        "description": "UC-22 E3: taken out because they left the project",
                        "type": "array",
                        "items": {
                            "type": "object",
                            "additionalProperties": false,
                            "required": [
                                "name",
                                "at"
                            ],
                            "properties": {
                                "name": {
                                    "type": "string"
                                },
                                "at": {
                                    "type": "string",
                                    "format": "date-time"
                                }
                            }
                        }
                    },
                    "status": {
                        "type": "string",
                        "enum": [
                            "active",
                            "ended"
                        ]
                    },
                    "startedAt": {
                        "type": "string",
                        "format": "date-time"
                    },
                    "endedAt": {
                        "type": "string",
                        "format": "date-time",
                        "nullable": true
                    },
                    "assignedAs": {
                        "description": "How MRs are assigned right now. Anyone while a Sparring plan waits for an answer or a pool has fewer than two people.",
                        "allOf": [
                            {
                                "$ref": "#/components/schemas/ReviewMode"
                            }
                        ]
                    },
                    "proposedNext": {
                        "description": "UC-22 A2: whom Balto proposes after a partner declined or did not answer",
                        "type": "object",
                        "nullable": true,
                        "additionalProperties": false,
                        "required": [
                            "memberId",
                            "name"
                        ],
                        "properties": {
                            "memberId": {
                                "type": "string"
                            },
                            "name": {
                                "type": "string"
                            }
                        }
                    },
                    "openMrs": {
                        "type": "integer"
                    },
                    "myRole": {
                        "type": "string",
                        "nullable": true,
                        "enum": [
                            "lead",
                            "partner",
                            "pool",
                            null
                        ]
                    },
                    "myAnswer": {
                        "nullable": true,
                        "allOf": [
                            {
                                "$ref": "#/components/schemas/PlanAnswerState"
                            }
                        ]
                    },
                    "canEdit": {
                        "type": "boolean"
                    }
                }
            },
            "ReviewPlanDetail": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "plan",
                    "open",
                    "merged"
                ],
                "properties": {
                    "plan": {
                        "$ref": "#/components/schemas/ReviewPlan"
                    },
                    "open": {
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/MrSummary"
                        }
                    },
                    "merged": {
                        "description": "The MRs no longer open, with who reviewed each",
                        "type": "array",
                        "items": {
                            "type": "object",
                            "additionalProperties": false,
                            "required": [
                                "id",
                                "reference",
                                "title",
                                "webUrl",
                                "state",
                                "mergedAt",
                                "reviewers"
                            ],
                            "properties": {
                                "id": {
                                    "type": "string"
                                },
                                "reference": {
                                    "type": "string"
                                },
                                "title": {
                                    "type": "string"
                                },
                                "webUrl": {
                                    "type": "string"
                                },
                                "state": {
                                    "type": "string"
                                },
                                "mergedAt": {
                                    "type": "string",
                                    "format": "date-time",
                                    "nullable": true
                                },
                                "reviewers": {
                                    "type": "array",
                                    "items": {
                                        "type": "string"
                                    }
                                }
                            }
                        }
                    }
                }
            },
            "ReviewPlanSaved": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "created",
                    "plan"
                ],
                "properties": {
                    "created": {
                        "type": "boolean",
                        "description": "False when the ticket already had a plan (UC-22 E2)"
                    },
                    "plan": {
                        "$ref": "#/components/schemas/ReviewPlanDetail"
                    }
                }
            },
            "GeneralPartnerRequest": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "memberId",
                    "name",
                    "askedAt"
                ],
                "properties": {
                    "memberId": {
                        "type": "string"
                    },
                    "name": {
                        "type": "string"
                    },
                    "askedAt": {
                        "type": "string",
                        "format": "date-time"
                    }
                }
            },
            "ReviewPlanList": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "plans",
                    "generalRequests"
                ],
                "properties": {
                    "plans": {
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/ReviewPlan"
                        }
                    },
                    "generalRequests": {
                        "description": "UC-22 A11: members who asked the caller to be their general sparring partner",
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/GeneralPartnerRequest"
                        }
                    }
                }
            },
            "PartnerCandidates": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "limit",
                    "candidates"
                ],
                "properties": {
                    "limit": {
                        "type": "integer",
                        "description": "The limit of tickets for a sparring partner, from the working agreement (UC-22 E1)"
                    },
                    "candidates": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "additionalProperties": false,
                            "required": [
                                "memberId",
                                "name",
                                "ticketCount",
                                "atLimit",
                                "off",
                                "proposed"
                            ],
                            "properties": {
                                "memberId": {
                                    "type": "string"
                                },
                                "name": {
                                    "type": "string"
                                },
                                "ticketCount": {
                                    "type": "integer",
                                    "description": "Tickets they are sparring partner on now"
                                },
                                "atLimit": {
                                    "type": "boolean"
                                },
                                "off": {
                                    "description": "Time off in the coming week, as dates. Never the reason.",
                                    "type": "object",
                                    "nullable": true,
                                    "additionalProperties": false,
                                    "required": [
                                        "from",
                                        "until"
                                    ],
                                    "properties": {
                                        "from": {
                                            "type": "string",
                                            "format": "date"
                                        },
                                        "until": {
                                            "type": "string",
                                            "format": "date"
                                        }
                                    }
                                },
                                "proposed": {
                                    "type": "boolean"
                                }
                            }
                        }
                    }
                }
            },
            "GeneralPartner": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "partner",
                    "onlyWithSparring",
                    "candidates",
                    "requests"
                ],
                "properties": {
                    "partner": {
                        "type": "object",
                        "nullable": true,
                        "additionalProperties": false,
                        "required": [
                            "memberId",
                            "name",
                            "answer",
                            "askedAt",
                            "ticketCount",
                            "offUntil"
                        ],
                        "properties": {
                            "memberId": {
                                "type": "string"
                            },
                            "name": {
                                "type": "string"
                            },
                            "answer": {
                                "type": "string",
                                "enum": [
                                    "asked",
                                    "accepted",
                                    "declined",
                                    "unavailable"
                                ]
                            },
                            "askedAt": {
                                "type": "string",
                                "format": "date-time"
                            },
                            "ticketCount": {
                                "type": "integer"
                            },
                            "offUntil": {
                                "type": "string",
                                "format": "date-time",
                                "nullable": true
                            }
                        }
                    },
                    "onlyWithSparring": {
                        "type": "boolean"
                    },
                    "candidates": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "additionalProperties": false,
                            "required": [
                                "memberId",
                                "name"
                            ],
                            "properties": {
                                "memberId": {
                                    "type": "string"
                                },
                                "name": {
                                    "type": "string"
                                }
                            }
                        }
                    },
                    "requests": {
                        "type": "array",
                        "items": {
                            "$ref": "#/components/schemas/GeneralPartnerRequest"
                        }
                    }
                }
            },
            "GeneralPartnerInput": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "memberId"
                ],
                "properties": {
                    "memberId": {
                        "type": "string",
                        "nullable": true,
                        "description": "Null removes the partner"
                    },
                    "onlyWithSparring": {
                        "type": "boolean"
                    }
                }
            },
            "GeneralPartnerAnswer": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "memberId",
                    "accept"
                ],
                "properties": {
                    "memberId": {
                        "type": "string",
                        "description": "The member who asked"
                    },
                    "accept": {
                        "type": "boolean"
                    }
                }
            },
            "PanelView": {
                "description": "UC-25: what the Balto panel shows to the member whose token asked. Metadata only.",
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "mergeRequest",
                    "heldSince",
                    "plan",
                    "planChoice",
                    "reviewOptions",
                    "setReviewer"
                ],
                "properties": {
                    "mergeRequest": {
                        "$ref": "#/components/schemas/MergeRequest"
                    },
                    "heldSince": {
                        "type": "string",
                        "format": "date-time",
                        "nullable": true,
                        "description": "Since when the holder has held the MR: this MR's own timeline, never a person's speed"
                    },
                    "plan": {
                        "description": "The review plan that applies, as one line: its mode and people. Null with none.",
                        "type": "object",
                        "nullable": true,
                        "additionalProperties": false,
                        "required": [
                            "label",
                            "mode",
                            "general",
                            "people"
                        ],
                        "properties": {
                            "label": {
                                "type": "string",
                                "nullable": true,
                                "description": "The Jira key, the title, or the MR's reference. Null for a general sparring partner."
                            },
                            "mode": {
                                "$ref": "#/components/schemas/ReviewMode"
                            },
                            "general": {
                                "type": "boolean"
                            },
                            "people": {
                                "type": "array",
                                "items": {
                                    "type": "string"
                                },
                                "description": "First names"
                            }
                        }
                    },
                    "planChoice": {
                        "description": "UC-25 steps 2 and 3, A1, E4: the choice of who reviews, for the member who may make it. Null for everyone else (A5, E6) and once the MR is merged or closed.",
                        "type": "object",
                        "nullable": true,
                        "additionalProperties": false,
                        "required": [
                            "scope",
                            "jiraKey",
                            "projectPath",
                            "prefilled",
                            "candidates"
                        ],
                        "properties": {
                            "scope": {
                                "type": "string",
                                "enum": [
                                    "ticket",
                                    "merge_request"
                                ],
                                "description": "What saving creates or changes: the plan of the ticket, or a plan for this MR only (A1, E4)"
                            },
                            "jiraKey": {
                                "type": "string",
                                "nullable": true
                            },
                            "projectPath": {
                                "type": "string"
                            },
                            "prefilled": {
                                "description": "What the choice starts with: the plan in force, else the member's general sparring partner, else Anyone",
                                "type": "object",
                                "additionalProperties": false,
                                "required": [
                                    "mode",
                                    "people"
                                ],
                                "properties": {
                                    "mode": {
                                        "$ref": "#/components/schemas/ReviewMode"
                                    },
                                    "people": {
                                        "type": "array",
                                        "items": {
                                            "type": "string"
                                        },
                                        "description": "GitLab usernames"
                                    }
                                }
                            },
                            "candidates": {
                                "description": "Everyone else allocated to the project whose GitLab username is known. Counts are tickets, never a speed; time off is dates, never a reason.",
                                "type": "array",
                                "items": {
                                    "type": "object",
                                    "additionalProperties": false,
                                    "required": [
                                        "username",
                                        "name",
                                        "proposed",
                                        "atLimit",
                                        "off"
                                    ],
                                    "properties": {
                                        "username": {
                                            "type": "string"
                                        },
                                        "name": {
                                            "type": "string"
                                        },
                                        "proposed": {
                                            "type": "boolean"
                                        },
                                        "atLimit": {
                                            "type": "boolean"
                                        },
                                        "off": {
                                            "type": "object",
                                            "nullable": true,
                                            "additionalProperties": false,
                                            "required": [
                                                "from",
                                                "until"
                                            ],
                                            "properties": {
                                                "from": {
                                                    "type": "string"
                                                },
                                                "until": {
                                                    "type": "string"
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    },
                    "reviewOptions": {
                        "description": "UC-25 A4: set only for a reviewer whose response the MR waits for",
                        "allOf": [
                            {
                                "$ref": "#/components/schemas/ReviewOptions"
                            }
                        ],
                        "nullable": true
                    },
                    "setReviewer": {
                        "description": "UC-25 step 7: for the author, the reviewer Balto named whom GitLab's reviewer field does not show. The extension sets it only after the member's click. Null for everyone else and when GitLab shows them.",
                        "type": "object",
                        "nullable": true,
                        "additionalProperties": false,
                        "required": [
                            "username",
                            "firstName"
                        ],
                        "properties": {
                            "username": {
                                "type": "string"
                            },
                            "firstName": {
                                "type": "string"
                            }
                        }
                    }
                }
            },
            "PanelAction": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "action"
                ],
                "properties": {
                    "action": {
                        "type": "string",
                        "enum": [
                            "commit",
                            "hand_off",
                            "hand_back"
                        ]
                    },
                    "choice": {
                        "$ref": "#/components/schemas/CommitChoice"
                    },
                    "to": {
                        "type": "string",
                        "nullable": true,
                        "description": "For hand_off: the member who takes the review, or null to return the MR to \"Needs reviewer\" (UC-07 E1)"
                    },
                    "reason": {
                        "type": "string",
                        "nullable": true,
                        "enum": [
                            "no_capacity",
                            "wrong_person",
                            "away",
                            null
                        ]
                    }
                }
            },
            "PublicReviewPlanInput": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "projectPath",
                    "mode",
                    "people"
                ],
                "properties": {
                    "projectPath": {
                        "type": "string",
                        "maxLength": 255
                    },
                    "jiraKey": {
                        "type": "string",
                        "maxLength": 50,
                        "nullable": true
                    },
                    "title": {
                        "type": "string",
                        "maxLength": 120,
                        "nullable": true
                    },
                    "mergeRequestUrl": {
                        "type": "string",
                        "maxLength": 2000,
                        "nullable": true,
                        "description": "A plan for this MR only"
                    },
                    "mode": {
                        "$ref": "#/components/schemas/ReviewMode"
                    },
                    "everyPartnerReviews": {
                        "type": "boolean"
                    },
                    "people": {
                        "description": "GitLab usernames of members",
                        "type": "array",
                        "maxItems": 20,
                        "items": {
                            "type": "string",
                            "maxLength": 255
                        }
                    }
                }
            },
            "PublicReviewPlanSaved": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "created",
                    "plan"
                ],
                "properties": {
                    "created": {
                        "type": "boolean"
                    },
                    "plan": {
                        "$ref": "#/components/schemas/ReviewPlan"
                    }
                }
            }
        }
    }
};
