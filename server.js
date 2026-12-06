import 'dotenv/config';
import express from "express";
import login from './auth/login.js';
import signup from './auth/signup.js';
import search from './search.js';
import identifyUser from './auth/identifyUser.js';

const server = express();

server.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }

  next();
});

server.use(express.json());
server.use(identifyUser);

const port = process.env.PORT || 8000;

server.get('/health', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({ status: 'ok' });
});

server.get('/', (req, res) => {
  res.json({ message: 'Server is running.', user: req.user ?? null });
})

server.get('/api/me', (req, res) => {
  if (!req.user) {
    return res.status(401).json({ error: 'You must be logged in.' });
  }

  return res.json({ user: req.user });
});

server.use('/api/signup', signup);
server.use('/api/login', login);
server.use('/api/search', search);

server.listen(port, '0.0.0.0',
  () => {
    console.log(`Server is running at: http://localhost:${port}`)
  });
