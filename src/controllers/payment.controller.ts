import { Response } from 'express';
import { AuthRequest } from '../middleware/auth.middleware';
import { supabase } from '../config/supabase';
import { v4 as uuidv4 } from 'uuid';
import { EmailService } from '../services/email.service';

export class PaymentController {
  private emailService = new EmailService();

  async initiatePayment(req: AuthRequest, res: Response) {
    try {
      const { reservation_id, method, card_data } = req.body;

      // Verificar que la reserva existe y pertenece al usuario
      const { data: reservation, error: reservationError } = await supabase
        .from('reservations')
        .select('*')
        .eq('id', reservation_id)
        .eq('user_id', req.user!.id)
        .single();

      if (reservationError || !reservation) {
        return res.status(404).json({ error: 'Reserva no encontrada' });
      }

      if (reservation.status !== 'pending_payment') {
        return res.status(400).json({ error: 'Esta reserva ya fue procesada' });
      }

      // Crear registro de pago
      const paymentId = uuidv4();
      const transactionRef = `TXN-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

      const { data: payment, error: paymentError } = await supabase
        .from('payments')
        .insert({
          id: paymentId,
          reservation_id,
          method,
          amount: reservation.total_amount,
          status: 'pending',
          transaction_ref: transactionRef,
          metadata: {
            card_data: method === 'card' ? card_data : null,
            initiated_at: new Date().toISOString()
          }
        })
        .select()
        .single();

      if (paymentError) {
        console.error('Error creating payment:', paymentError);
        return res.status(500).json({ error: 'Error al crear el pago' });
      }

      res.json({
        payment_id: paymentId,
        status: 'pending',
        transaction_ref: transactionRef
      });
    } catch (error) {
      console.error('Error in initiatePayment:', error);
      res.status(500).json({ error: 'Error al iniciar el pago' });
    }
  }

  async simulateYapePayment(req: AuthRequest, res: Response) {
    try {
      const { payment_id } = req.params;
      const force = req.query.force as string;

      // Simular delay de procesamiento
      await new Promise(resolve => setTimeout(resolve, 2000));

      const status = force === 'failed' ? 'failed' : 'success';

      // Actualizar pago
      const { data: payment, error: paymentError } = await supabase
        .from('payments')
        .update({
          status,
          updated_at: new Date().toISOString()
        })
        .eq('id', payment_id)
        .select()
        .single();

      if (paymentError) {
        console.error('Error updating payment:', paymentError);
        return res.status(500).json({ error: 'Error al actualizar el pago' });
      }

      // Si el pago fue exitoso, actualizar reserva y enviar email
      if (status === 'success') {
        const { error: reservationError } = await supabase
          .from('reservations')
          .update({
            status: 'confirmed',
            locked_until: null
          })
          .eq('id', payment.reservation_id);

        if (reservationError) {
          console.error('Error updating reservation:', reservationError);
          return res.status(500).json({ error: 'Error al confirmar la reserva' });
        }

        // ✨ NUEVO: Enviar email de confirmación
        try {
          await this.emailService.sendReservationConfirmation(payment.reservation_id);
          console.log('✅ Email de confirmación enviado');
        } catch (emailError) {
          console.error('⚠️ Error al enviar email:', emailError);
          // No fallar el pago si el email falla
        }
      }

      res.json({
        payment_id,
        status,
        message: status === 'success' ? 'Pago procesado exitosamente' : 'Pago rechazado'
      });
    } catch (error) {
      console.error('Error in simulateYapePayment:', error);
      res.status(500).json({ error: 'Error al procesar el pago' });
    }
  }

  async simulateCardPayment(req: AuthRequest, res: Response) {
    try {
      const { payment_id } = req.params;
      const force = req.query.force as string;

      // Simular delay de procesamiento
      await new Promise(resolve => setTimeout(resolve, 1500));

      const status = force === 'failed' ? 'failed' : 'success';
      const authCode = status === 'success' 
        ? `AUTH${Math.random().toString(36).substr(2, 6).toUpperCase()}` 
        : null;

      // Actualizar pago
      const { data: payment, error: paymentError } = await supabase
        .from('payments')
        .update({
          status,
          metadata: {
            authorization_code: authCode,
            card_type: 'visa',
            simulated: true
          }
        })
        .eq('id', payment_id)
        .select()
        .single();

      if (paymentError) {
        console.error('Error updating payment:', paymentError);
        return res.status(500).json({ error: 'Error al actualizar el pago' });
      }

      // Si el pago fue exitoso, actualizar reserva y enviar email
      if (status === 'success') {
        const { error: reservationError } = await supabase
          .from('reservations')
          .update({
            status: 'confirmed',
            locked_until: null
          })
          .eq('id', payment.reservation_id);

        if (reservationError) {
          console.error('Error updating reservation:', reservationError);
          return res.status(500).json({ error: 'Error al confirmar la reserva' });
        }

        // ✨ NUEVO: Enviar email de confirmación
        try {
          await this.emailService.sendReservationConfirmation(payment.reservation_id);
          console.log('✅ Email de confirmación enviado');
        } catch (emailError) {
          console.error('⚠️ Error al enviar email:', emailError);
          // No fallar el pago si el email falla
        }
      }

      res.json({
        payment_id,
        status,
        authorization_code: authCode,
        message: status === 'success' ? 'Pago procesado exitosamente' : 'Pago rechazado'
      });
    } catch (error) {
      console.error('Error in simulateCardPayment:', error);
      res.status(500).json({ error: 'Error al procesar el pago' });
    }
  }

  async getPayment(req: AuthRequest, res: Response) {
    try {
      const { id } = req.params;

      const { data: payment, error } = await supabase
        .from('payments')
        .select('*, reservations(*)')
        .eq('id', id)
        .single();

      if (error) {
        console.error('Error fetching payment:', error);
        return res.status(404).json({ error: 'Pago no encontrado' });
      }

      res.json(payment);
    } catch (error) {
      console.error('Error in getPayment:', error);
      res.status(500).json({ error: 'Error al obtener el pago' });
    }
  }
}