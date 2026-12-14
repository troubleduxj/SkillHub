FROM node:24-slim AS builder

WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.10.0 --activate

COPY package.json ./
RUN pnpm install

COPY tsconfig.json ./
COPY src ./src
COPY migrations ./migrations
RUN pnpm run build

FROM node:24-slim AS runner

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8787
ENV HOST=0.0.0.0
ENV DATA_DIR=/app/data
ENV STORAGE_DRIVER=fs

RUN corepack enable && corepack prepare pnpm@10.10.0 --activate

COPY package.json ./
RUN pnpm install --prod

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/migrations ./migrations
RUN mkdir -p /app/data/db /app/data/vault

EXPOSE 8787

CMD ["node", "dist/node.js"]
