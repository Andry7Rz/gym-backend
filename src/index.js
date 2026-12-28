const express = require('express');
const cors = require('cors');
require('dotenv').config();

const aiRoutes = require('./routes/ai.routes');
const analyticsRoutes = require('./routes/analytics.routes');
const assignmentRoutes = require('./routes/assignment.routes');
const authRoutes = require('./routes/auth.routes');
const exerciseRoutes = require('./routes/exercise.routes');
const historyRoutes = require('./routes/history.routes');
const messageRoutes = require('./routes/message.routes');
const { authLimiter, globalLimiter } = require('./middlewares/rateLimit.middleware');
const profileRoutes = require('./routes/profile.routes');
const recoverPasswordRoutes = require('./routes/recoverPassword.routes');
const routineRoutes = require('./routes/routine.routes');
const sessionRoutes = require('./routes/session.routes');
const subscriptionRoutes = require('./routes/subscription.routes');
const trainerClientRoutes = require('./routes/trainerClient.routes');
const trainerRoutes = require('./routes/trainer.routes');
const userRoutes = require('./routes/user.routes');
const helmet = require('helmet');
const morgan = require('morgan');

const app = express();

// Detrás de un proxy (Render, Nginx...) definir TRUST_PROXY=1 para ver la IP real
if (process.env.TRUST_PROXY) {
  app.set('trust proxy', Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);
}

app.use(cors());
app.use(helmet());
app.use(morgan('dev'));
app.use(express.json());

app.get('/api/health', (req, res) => {
  res.status(200).json({ status: 'OK', message: 'Servidor Express conectado' });
});

app.use('/api', globalLimiter);
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);

app.use('/api/ai', aiRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/assignments', assignmentRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/auth', recoverPasswordRoutes);
app.use('/api/exercises', exerciseRoutes);
app.use('/api/history', historyRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/profiles', profileRoutes);
app.use('/api/routines', routineRoutes);
app.use('/api/sessions', sessionRoutes);
app.use('/api/subscriptions', subscriptionRoutes);
app.use('/api/trainer-client', trainerClientRoutes);
app.use('/api/trainers', trainerRoutes);
app.use('/api/users', userRoutes);

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => {
  console.log(`Servidor corriendo en http://localhost:${PORT}`);
});