import { Router } from 'express';
import { ReservationController } from '../controllers/reservation.controller';
import { authenticate } from '../middleware/auth.middleware';

const router = Router();
const reservationController = new ReservationController();

// Todas requieren autenticación
router.use(authenticate);

// ✅ RUTAS ESPECÍFICAS PRIMERO (importante el orden)
router.get('/:id/pdf', (req, res) => reservationController.generateReservationPDF(req, res));

// ✅ RUTAS GENÉRICAS DESPUÉS
router.post('/', (req, res) => reservationController.createReservation(req, res));
router.get('/', (req, res) => reservationController.getReservations(req, res));
router.get('/:id', (req, res) => reservationController.getReservation(req, res));
router.patch('/:id', (req, res) => reservationController.cancelReservation(req, res));

export default router;