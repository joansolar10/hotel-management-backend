import { Router } from 'express';
import { AuthController } from '../controllers/auth.controller';
import { authenticate } from '../middleware/auth.middleware';

const router = Router();
const authController = new AuthController();

router.post('/google', (req, res) => authController.googleLogin(req, res));
router.get('/me', authenticate, (req, res) => authController.getCurrentUser(req, res));

export default router;