# Optional browser preview; the native app is built through Tauri.
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build
EXPOSE 1420
CMD ["npm", "run", "preview", "--", "--host", "0.0.0.0", "--port", "1420"]
