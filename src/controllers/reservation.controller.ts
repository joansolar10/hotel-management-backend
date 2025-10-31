import { Response } from 'express';
import { AuthRequest } from '../middleware/auth.middleware';
import { supabase } from '../config/supabase';
import { PDFService } from '../services/pdf.service';

export class ReservationController {
  async createReservation(req: AuthRequest, res: Response) {
    try {
      const { room_id, check_in, check_out, guests, guest_details } = req.body;
      const userId = req.user!.id;

      // ✨ Normalizar fechas (extraer solo YYYY-MM-DD)
      const normalizedCheckIn = check_in.split('T')[0];
      const normalizedCheckOut = check_out.split('T')[0];

      console.log('📅 Fechas recibidas:', { check_in, check_out });
      console.log('📅 Fechas normalizadas:', { normalizedCheckIn, normalizedCheckOut });

      // Verificar disponibilidad
      const { data: isAvailable } = await supabase
        .rpc('check_room_availability', {
          p_room_id: room_id,
          p_check_in: normalizedCheckIn,
          p_check_out: normalizedCheckOut
        });

      if (!isAvailable) {
        return res.status(409).json({ 
          error: 'La habitación no está disponible para las fechas seleccionadas' 
        });
      }

      // Obtener precio de la habitación
      const { data: room } = await supabase
        .from('rooms')
        .select('price_per_night')
        .eq('id', room_id)
        .single();

      if (!room) {
        return res.status(404).json({ error: 'Habitación no encontrada' });
      }

      // Calcular total
      const [y1, m1, d1] = normalizedCheckIn.split('-').map(Number);
      const [y2, m2, d2] = normalizedCheckOut.split('-').map(Number);
      const checkInDate = new Date(y1, m1 - 1, d1);
      const checkOutDate = new Date(y2, m2 - 1, d2);
      const nights = Math.ceil((checkOutDate.getTime() - checkInDate.getTime()) / (1000 * 60 * 60 * 24));
      const totalAmount = room.price_per_night * nights;

      console.log('💰 Cálculo:', { nights, pricePerNight: room.price_per_night, totalAmount });

      // Crear reserva con bloqueo temporal (15 minutos)
      const lockedUntil = new Date(Date.now() + 15 * 60 * 1000);

      const { data: reservation, error } = await supabase
        .from('reservations')
        .insert({
          user_id: userId,
          room_id,
          check_in: normalizedCheckIn,
          check_out: normalizedCheckOut,
          guests,
          guest_details,
          total_amount: totalAmount,
          status: 'pending_payment',
          locked_until: lockedUntil.toISOString()
        })
        .select()
        .single();

      if (error) {
        console.error('Error creating reservation:', error);
        return res.status(500).json({ error: 'Error al crear la reserva' });
      }

      res.status(201).json(reservation);
    } catch (error) {
      console.error('Error in createReservation:', error);
      res.status(500).json({ error: 'Error al procesar la reserva' });
    }
  }

  async getReservations(req: AuthRequest, res: Response) {
    try {
      const userId = req.query.user_id || req.user!.id;

      const { data, error } = await supabase
        .from('reservations')
        .select(`
          *,
          rooms(*),
          payments(*)
        `)
        .eq('user_id', userId)
        .order('created_at', { ascending: false });

      if (error) {
        console.error('Error fetching reservations:', error);
        return res.status(500).json({ error: 'Error al obtener reservas' });
      }

      res.json(data);
    } catch (error) {
      console.error('Error in getReservations:', error);
      res.status(500).json({ error: 'Error al procesar solicitud' });
    }
  }

  async getReservation(req: AuthRequest, res: Response) {
    try {
      const { id } = req.params;

      const { data, error } = await supabase
        .from('reservations')
        .select(`
          *,
          rooms(*),
          users(*),
          payments(*)
        `)
        .eq('id', id)
        .single();

      if (error) {
        console.error('Error fetching reservation:', error);
        return res.status(404).json({ error: 'Reserva no encontrada' });
      }

      // Verificar que la reserva pertenece al usuario
      if (data.user_id !== req.user!.id && req.user!.role !== 'admin') {
        return res.status(403).json({ error: 'Acceso denegado' });
      }

      res.json(data);
    } catch (error) {
      console.error('Error in getReservation:', error);
      res.status(500).json({ error: 'Error al obtener reserva' });
    }
  }

  async cancelReservation(req: AuthRequest, res: Response) {
    try {
      const { id } = req.params;

      // Obtener reserva
      const { data: reservation } = await supabase
        .from('reservations')
        .select('*')
        .eq('id', id)
        .single();

      if (!reservation) {
        return res.status(404).json({ error: 'Reserva no encontrada' });
      }

      // Verificar permisos
      if (reservation.user_id !== req.user!.id && req.user!.role !== 'admin') {
        return res.status(403).json({ error: 'Acceso denegado' });
      }

      // Verificar que se puede cancelar
      if (reservation.status === 'completed' || reservation.status === 'cancelled') {
        return res.status(400).json({ 
          error: 'Esta reserva no puede ser cancelada' 
        });
      }

      // Actualizar estado
      const { error } = await supabase
        .from('reservations')
        .update({ status: 'cancelled' })
        .eq('id', id);

      if (error) {
        console.error('Error cancelling reservation:', error);
        return res.status(500).json({ error: 'Error al cancelar reserva' });
      }

      res.json({ message: 'Reserva cancelada exitosamente' });
    } catch (error) {
      console.error('Error in cancelReservation:', error);
      res.status(500).json({ error: 'Error al procesar cancelación' });
    }
  }

  async generateReservationPDF(req: AuthRequest, res: Response) {
    try {
      const { id } = req.params;

      console.log('📄 Generando PDF para reserva:', id);
      console.log('👤 Usuario autenticado:', req.user?.id);

      // Verificar que la reserva existe y pertenece al usuario
      const { data: reservation, error } = await supabase
        .from('reservations')
        .select(`
          *,
          users (
            id,
            email,
            name,
            phone,
            dni
          ),
          rooms (
            code,
            type,
            description,
            price_per_night
          ),
          payments (
            id,
            method,
            status,
            transaction_ref
          )
        `)
        .eq('id', id)
        .eq('user_id', req.user!.id)
        .single();

      if (error) {
        console.error('❌ Error al buscar reserva:', error);
        return res.status(404).json({ error: 'Reserva no encontrada' });
      }

      if (!reservation) {
        console.error('❌ Reserva no encontrada para el usuario');
        return res.status(404).json({ error: 'Reserva no encontrada' });
      }

      console.log('✅ Reserva encontrada:', reservation.id);
      console.log('📊 Datos de reserva:', {
        room: reservation.rooms?.code,
        user: reservation.users?.name,
        payments: reservation.payments?.length || 0,
        check_in: reservation.check_in,
        check_out: reservation.check_out
      });

      // Generar PDF
      console.log('📝 Iniciando generación de PDF...');
      const pdfService = new PDFService();
      const pdfUrl = await pdfService.generateReservationPDF(reservation as any);
      
      console.log('📎 PDF generado en Supabase:', pdfUrl);

      // Descargar el PDF desde Supabase
      console.log('⬇️ Descargando PDF desde Supabase Storage...');
      const response = await fetch(pdfUrl);
      
      if (!response.ok) {
        console.error('❌ Error al descargar PDF desde Supabase:', response.status, response.statusText);
        throw new Error(`Error al descargar PDF: ${response.status}`);
      }

      const pdfBuffer = await response.arrayBuffer();
      console.log('📦 PDF descargado correctamente, tamaño:', pdfBuffer.byteLength, 'bytes');

      // Enviar PDF al cliente
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="Reserva-${id.substring(0, 8)}.pdf"`);
      res.send(Buffer.from(pdfBuffer));

      console.log('✅ PDF enviado al cliente exitosamente');
    } catch (error) {
      console.error('❌ Error in generateReservationPDF:', error);
      res.status(500).json({ 
        error: 'Error al generar el PDF',
        details: error instanceof Error ? error.message : 'Unknown error'
      });
    }
  }
}