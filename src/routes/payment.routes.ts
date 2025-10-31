import { Router } from 'express';
import { PaymentController } from '../controllers/payment.controller';
import { authenticate } from '../middleware/auth.middleware';

const router = Router();
const paymentController = new PaymentController();

// Todas requieren autenticación
router.use(authenticate);

router.post('/initiate', (req, res) => paymentController.initiatePayment(req, res));
router.post('/simulate/yape/:payment_id', (req, res) => paymentController.simulateYapePayment(req, res));
router.post('/simulate/card/:payment_id', (req, res) => paymentController.simulateCardPayment(req, res));
router.get('/:id', (req, res) => paymentController.getPayment(req, res));

export default router;