import 'dotenv/config';
import express from "express";
import login from './auth/login.js';
import signup from './auth/signup.js';
import search from './search.js';

const server = express();

server.use(express.json());

const port = process.env.PORT || 8000;

server.get('/', (req, res) => {
  res.send("Server is running");
})

server.use('/api/signup', signup);
server.use('/api/login', login);
server.use('/api/search', search);

server.listen(port,
  () => {
    console.log(`Server is running at: http://localhost:${port}`)
  });
