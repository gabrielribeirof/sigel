FROM node:24-bookworm-slim

WORKDIR /app


COPY package.json ./
COPY yarn.lock ./

RUN yarn install --frozen-lockfile --non-interactive \
    && yarn cache clean

COPY . .

EXPOSE 5173

CMD ["yarn", "run", "dev", "--", "--host", "0.0.0.0"]