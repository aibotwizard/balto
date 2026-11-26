# Balto in one small image: the web app and the extension are built with Node, the binary with Go,
# and the final image holds the binary only (ROADMAP R15). Balto makes no outgoing calls, so the
# image needs no CA certificates.
#   docker build -t balto .
#   docker run -p 5005:5005 -v balto-data:/data -e BALTO_BASE_URL=https://balto.company.internal balto

# Node 24 with npm 11, which wrote the lock files.
FROM node:24-bookworm-slim AS web
WORKDIR /src
COPY package.json package-lock.json tsconfig.base.json ./
COPY app/package.json app/package-lock.json app/
COPY extension/package.json extension/package-lock.json extension/
RUN npm ci --ignore-scripts --no-audit --no-fund && npm --prefix app ci --no-audit --no-fund && npm --prefix extension ci --no-audit --no-fund
COPY api api
COPY app app
COPY extension extension
RUN npm --prefix app run build && npm --prefix extension run build

FROM golang:1.25-bookworm AS go
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY cmd cmd
COPY internal internal
COPY --from=web /src/app/dist internal/web/dist
ARG BALTO_VERSION=dev
RUN CGO_ENABLED=0 go build -trimpath -ldflags "-s -w -X main.version=${BALTO_VERSION}" -o /balto ./cmd/balto \
 && mkdir -p /out/data && chown 65532:65532 /out/data

FROM scratch
COPY --from=go /balto /balto
COPY --from=go --chown=65532:65532 /out/data /data
USER 65532:65532
ENV BALTO_ADDR=0.0.0.0:5005 BALTO_DATA=/data BALTO_TRUST_PROXY=true
EXPOSE 5005
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD ["/balto", "health"]
ENTRYPOINT ["/balto"]
CMD ["serve"]
