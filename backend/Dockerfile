FROM node:24-bookworm-slim

WORKDIR /app


COPY package.json ./
COPY yarn.lock ./

RUN yarn install --frozen-lockfile --non-interactive \
    && yarn cache clean

COPY . .

EXPOSE 4000 9229

CMD ["yarn", "run", "dev"]