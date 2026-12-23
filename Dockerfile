FROM node:24.24.0

WORKDIR /opt/pong

COPY .yarn .yarn
COPY .yarnrc.yml .
COPY package.json .
COPY yarn.lock .

RUN yarn --immutable

COPY . .

ENTRYPOINT ["yarn", "start"]
