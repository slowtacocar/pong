FROM node:24.24.0-trixie-slim@sha256:fc3d17e5f2086c620cceb5410af6a7b1e44e6e3079865fbd991101784c896fe6 AS dependencies

WORKDIR /opt/pong

COPY .yarn/releases .yarn/releases
COPY .yarnrc.yml package.json yarn.lock ./
RUN YARN_ENABLE_IMMUTABLE_INSTALLS=true node .yarn/releases/yarn-4.4.0.cjs workspaces focus --production

FROM gcr.io/distroless/nodejs24-debian13:nonroot@sha256:5fdb66b60fd1637afb585b529db7d4a3c58df77d6deecae93e6fb918844497fe

WORKDIR /opt/pong
ENV NODE_ENV=production
COPY --from=dependencies /opt/pong/node_modules ./node_modules
COPY client ./client
COPY server ./server

EXPOSE 3000
CMD ["server/index.js"]
