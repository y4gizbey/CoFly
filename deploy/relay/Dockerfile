# Derleme bağlamı depo köküdür: docker build -f deploy/relay/Dockerfile .
FROM node:24-alpine AS build
WORKDIR /src
COPY package.json tsconfig.base.json ./
COPY packages/cofly-protocol packages/cofly-protocol
COPY packages/cofly-relay packages/cofly-relay
# Yalnızca iki paketin bağımlılıkları kurulur; masaüstü uygulamasının Electron'u sunucuya girmez.
RUN npm pkg set 'workspaces[0]=packages/cofly-protocol' 'workspaces[1]=packages/cofly-relay' \
 && npm install --no-audit --no-fund \
 && npm run build -w @cofly/protocol && npm run build -w @cofly/relay \
 && npm prune --omit=dev

FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /srv
COPY --from=build /src/node_modules node_modules
COPY --from=build /src/packages packages
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=4s CMD wget -qO- http://127.0.0.1:8787/healthz || exit 1
CMD ["node", "packages/cofly-relay/dist/main.js"]
