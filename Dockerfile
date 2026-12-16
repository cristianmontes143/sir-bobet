FROM node:20-alpine

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev

COPY server.js index.html ./
COPY images ./images
COPY audio ./audio

EXPOSE 3000

CMD ["npm", "start"]
