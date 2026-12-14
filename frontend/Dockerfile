FROM node:24-slim AS builder

WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.10.0 --activate

ARG VITE_API_BASE_URL=""
ARG VITE_BASE_PATH="/"
ARG VITE_ROUTER_MODE="browser"

ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
ENV VITE_BASE_PATH=$VITE_BASE_PATH
ENV VITE_ROUTER_MODE=$VITE_ROUTER_MODE

COPY package.json ./
RUN pnpm install

COPY tsconfig.json vite.config.ts index.html ./
COPY public ./public
COPY src ./src
RUN pnpm run build

FROM nginx:1.27-alpine AS runner

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
