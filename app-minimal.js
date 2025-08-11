// app-minimal.js - Test each part step by step
require('dotenv').config();
const mongoose = require('mongoose');
const cors = require('cors');        // Test 3
const helmet = require('helmet');    // Test 4
const rateLimit = require('express-rate-limit'); // Test 5
const morgan = require('morgan');    // Test 6
const socketIo = require('socket.io');
const http = require('http');






console.log('1. Starting app...');

console.log('2. Loading basic modules...');
const express = require('express');
const app = express();
const server = http.createServer(app);
console.log('3. Basic middleware...');
app.use(express.json());
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100
});
app.use(limiter);

const io = socketIo(server, {
  cors: {
    origin: process.env.CLIENT_URL || "http://localhost:3000",
    methods: ["GET", "POST"]
  }
});


app.use(cors({
  origin: process.env.CLIENT_URL || 'http://localhost:3000'
}));

console.log('4. Simple route...');
app.get('/test', (req, res) => {
  res.json({ message: 'working' });
});

console.log('5. Starting server...');
const PORT = 3001;
app.listen(PORT, () => {
  console.log(`✅ Minimal server running on port ${PORT}`);
});

console.log('6. App setup complete');