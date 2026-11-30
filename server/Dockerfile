FROM node:26-bookworm-slim

WORKDIR /app/server
COPY server/package.json server/package-lock.json ./

RUN mkdir -p /var/lib/voiceshield \
    && chown node:node /app/server /var/lib/voiceshield

USER node
RUN npm ci --omit=dev

COPY --chown=node:node server/src ./src

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    DATABASE_PATH=/var/lib/voiceshield/voiceshield.sqlite

EXPOSE 3000
CMD ["npm", "start"]
