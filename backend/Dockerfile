FROM node:22-alpine
WORKDIR /app
ENV DB_HOST=db
ENV MYSQL_ROOT_PASSWORD=rootpass
ENV MYSQL_DATABASE=tasksdb
COPY package.json .
RUN npm install
COPY index.js .
EXPOSE 3000
CMD ["npm", "start"]
