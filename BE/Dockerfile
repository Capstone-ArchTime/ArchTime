# The API with Git (mining) and LibreOffice (preview of Word and PowerPoint documents). For hosts where packages cannot be
# installed next to the Node runtime, such as Render. See docs/deployment-document-preview.md.
#   docker build -t archtime-be BE
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates git tini libreoffice-writer libreoffice-impress fonts-dejavu fonts-liberation fonts-noto-core \
  && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
# /api-docs is made from the comments of the route files when the server starts.
COPY --from=build --chown=node:node /app/src/presentation/routes ./src/presentation/routes
RUN mkdir mining-cache && chown node:node /app mining-cache
USER node
EXPOSE 4000
# tini ends what a stopped conversion leaves behind.
ENTRYPOINT ["tini", "--"]
CMD ["node", "dist/server.js"]
