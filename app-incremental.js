require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const morgan = require('morgan');
const socketIo = require('socket.io');
const http = require('http');

console.log('1. Starting incremental app...');

const app = express();
const server = http.createServer(app);

console.log('2. Adding basic middleware...');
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

console.log('3. Testing helmet...');
try {
  app.use(helmet());
  console.log('✅ Helmet added successfully');
} catch (error) {
  console.log('❌ Helmet failed:', error.message);
}

console.log('4. Testing morgan...');
try {
  app.use(morgan('combined'));
  console.log('✅ Morgan added successfully');
} catch (error) {
  console.log('❌ Morgan failed:', error.message);
}

console.log('5. Testing MongoDB connection...');
try {
  mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/school_management', {
    useNewUrlParser: true,
    useUnifiedTopology: true,
  });
  
  mongoose.connection.on('connected', () => {
    console.log('✅ Connected to MongoDB');
  });
  
  mongoose.connection.on('error', (err) => {
    console.error('❌ MongoDB connection error:', err);
  });
  console.log('✅ MongoDB setup completed');
} catch (error) {
  console.log('❌ MongoDB setup failed:', error.message);
}

console.log('6. Testing Socket.IO...');
try {
  io.on('connection', (socket) => {
    console.log('User connected:', socket.id);
    
    socket.on('join_school', (schoolId) => {
      socket.join(schoolId);
      console.log(`User ${socket.id} joined school ${schoolId}`);
    });

    socket.on('disconnect', () => {
      console.log('User disconnected:', socket.id);
    });
  });
  
  app.set('io', io);
  console.log('✅ Socket.IO setup completed');
} catch (error) {
  console.log('❌ Socket.IO setup failed:', error.message);
}

// Test route
app.get('/test', (req, res) => {
  res.json({ message: 'incremental app working' });
});

console.log('7. Testing individual routes...');

// Test each route individually - UNCOMMENT ONE AT A TIME
const routes = [
  { path: '/auth', file: './routes/minimal-test' },
  { path: '/schools', file: './routes/schools' },
  { path: '/users', file: './routes/users' },
  { path: '/classes', file: './routes/classes' },
  { path: '/subjects', file: './routes/subjects' },
  { path: '/timetable', file: './routes/timetable' },
  { path: '/attendance', file: './routes/attendance' },
  { path: '/grades', file: './routes/grades' },
  { path: '/fees', file: './routes/fees' },
  { path: '/communication', file: './routes/communication' },
  { path: '/calendar', file: './routes/calendar' },
  { path: '/library', file: './routes/library' },
  { path: '/exam', file: './routes/exam' }
];

// STEP 1: Test just the first route
try {
  console.log(`Testing route: ${routes[0].path} -> ${routes[0].file}`);
  const route = require(routes[0].file);
  app.use(routes[0].path, route);
  console.log(`✅ ${routes[0].path} loaded successfully`);
} catch (error) {
  console.log(`❌ ${routes[0].path} failed:`, error.message);
  console.log('🔧 This is your problematic route! Check:', routes[0].file);
}

// STEP 2: Uncomment below to test the next route after the first one works
/*
try {
  console.log(`Testing route: ${routes[1].path} -> ${routes[1].file}`);
  const route = require(routes[1].file);
  app.use(routes[1].path, route);
  console.log(`✅ ${routes[1].path} loaded successfully`);
} catch (error) {
  console.log(`❌ ${routes[1].path} failed:`, error.message);
  console.log('🔧 This is your problematic route! Check:', routes[1].file);
}
*/

// Continue this pattern for each route...

// Error handling middleware
// app.use((err, req, res, next) => {
//   console.error(err.stack);
//   res.status(500).json({ error: 'Something went wrong!' });
// });

// 404 handler
// app.use('*', (req, res) => {
//   res.status(404).json({ error: 'Route not found' });
// });

console.log('8. Starting server...');
const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`🚀 Incremental server running on port ${PORT}`);
  console.log(`🔗 Test: http://localhost:${PORT}/test`);
});

console.log('9. App setup complete');