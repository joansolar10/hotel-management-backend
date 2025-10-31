import PDFDocument from 'pdfkit';
import { supabase } from '../config/supabase';

interface ReservationData {
  id: string;
  check_in: string;
  check_out: string;
  guests: number;
  total_amount: number;
  guest_details: any;
  created_at: string;
  rooms: {
    code: string;
    type: string;
    description: string;
    price_per_night: number;
  };
  users: {
    name: string;
    email: string;
    phone: string;
    dni: string;
  };
  payments: any[];
}

export class PDFService {
  async generateReservationPDF(reservationData: ReservationData): Promise<string> {
    return new Promise(async (resolve, reject) => {
      try {
        const doc = new PDFDocument({ margin: 50 });
        const chunks: Buffer[] = [];

        doc.on('data', (chunk) => chunks.push(chunk));
        doc.on('end', async () => {
          try {
            const pdfBuffer = Buffer.concat(chunks);
            console.log('✅ PDF generado en memoria, tamaño:', pdfBuffer.length);
            
            const fileName = `reservations/${reservationData.id}.pdf`;
            console.log('📤 Intentando subir a Supabase Storage:', fileName);

            // Subir a Supabase Storage
            const { data: uploadData, error: uploadError } = await supabase.storage
              .from('pdfs')
              .upload(fileName, pdfBuffer, {
                contentType: 'application/pdf',
                upsert: true
              });

            if (uploadError) {
              console.error('❌ Error subiendo a Supabase Storage:', {
                message: uploadError.message,
                status: uploadError.status,
                statusCode: uploadError.statusCode
              });
              reject(new Error(`Error de Supabase Storage: ${uploadError.message}`));
              return;
            }

            console.log('✅ PDF subido correctamente:', uploadData);

            // Obtener URL pública
            const { data: urlData } = supabase.storage
              .from('pdfs')
              .getPublicUrl(fileName);

            console.log('🔗 URL pública generada:', urlData.publicUrl);

            // Guardar registro en base de datos
            const { error: dbError } = await supabase.from('pdf_storage').insert({
              reservation_id: reservationData.id,
              file_path: fileName,
              file_size: pdfBuffer.length
            });

            if (dbError) {
              console.warn('⚠️ Error guardando registro en pdf_storage:', dbError.message);
              // No rechazamos la promesa porque el PDF ya está subido
            }

            resolve(urlData.publicUrl);
          } catch (err) {
            console.error('❌ Error crítico en generación de PDF:', err);
            reject(err);
          }
        });

        // ✨ Descargar logo (si existe)
        let logoBuffer: Buffer | null = null;
        try {
          if (process.env.HOTEL_LOGO_URL) {
            const axios = require('axios');
            const response = await axios.get(process.env.HOTEL_LOGO_URL, {
              responseType: 'arraybuffer',
              timeout: 5000
            });
            logoBuffer = Buffer.from(response.data);
          }
        } catch (err) {
          console.warn('⚠️ No se pudo descargar el logo:', err);
        }

        // Header con logo (si existe) y nombre del hotel
        if (logoBuffer) {
          doc.image(logoBuffer, 50, 40, { width: 100 });
          doc
            .fontSize(24)
            .fillColor('#2563eb')
            .text('Hotel Los Andes', 160, 50);
        } else {
          doc
            .fontSize(24)
            .fillColor('#2563eb')
            .text('Hotel Los Andes', 50, 50);
        }

        doc
          .fontSize(10)
          .fillColor('#6b7280')
          .text('Av. Principal 123, Moche, La Libertad, Perú', 50, 80)
          .text('Tel: +51 123 456 789 | Email: info@hotellosandes.com', 50, 95);

        // Línea separadora
        doc
          .moveTo(50, 120)
          .lineTo(550, 120)
          .stroke('#e5e7eb');

        // Título
        doc
          .fontSize(20)
          .fillColor('#111827')
          .text('COMPROBANTE DE RESERVA', 50, 140);

        // Número de reserva
        doc
          .fontSize(12)
          .fillColor('#6b7280')
          .text(`Número de Reserva: ${reservationData.id.substring(0, 8).toUpperCase()}`, 50, 170)
          .text(`Fecha de emisión: ${new Date(reservationData.created_at).toLocaleDateString('es-PE')}`, 50, 185);

        // Estado
        const payment = reservationData.payments?.[0];
        const estado = payment?.status === 'success' ? 'CONFIRMADA' : 'PENDIENTE';
        doc
          .fontSize(14)
          .fillColor(payment?.status === 'success' ? '#10b981' : '#f59e0b')
          .text(`Estado: ${estado}`, 400, 170);

        // Sección: Datos del Huésped
        let yPos = 230;
        doc
          .fontSize(14)
          .fillColor('#2563eb')
          .text('DATOS DEL HUÉSPED', 50, yPos);

        yPos += 25;
        doc
          .fontSize(11)
          .fillColor('#374151')
          .text('Nombre:', 50, yPos)
          .text(reservationData.users.name || reservationData.guest_details.name, 200, yPos);

        yPos += 20;
        doc
          .text('Email:', 50, yPos)
          .text(reservationData.users.email, 200, yPos);

        yPos += 20;
        doc
          .text('Teléfono:', 50, yPos)
          .text(reservationData.users.phone || reservationData.guest_details.phone, 200, yPos);

        yPos += 20;
        doc
          .text('DNI:', 50, yPos)
          .text(reservationData.users.dni || reservationData.guest_details.dni, 200, yPos);

        // Línea separadora
        yPos += 30;
        doc
          .moveTo(50, yPos)
          .lineTo(550, yPos)
          .stroke('#e5e7eb');

        // Sección: Detalles de la Habitación
        yPos += 20;
        doc
          .fontSize(14)
          .fillColor('#2563eb')
          .text('DETALLES DE LA HABITACIÓN', 50, yPos);

        yPos += 25;
        doc
          .fontSize(11)
          .fillColor('#374151')
          .text('Habitación:', 50, yPos)
          .text(`${reservationData.rooms.code} - ${this.getRoomTypeName(reservationData.rooms.type)}`, 200, yPos);

        yPos += 20;
        doc
          .text('Descripción:', 50, yPos)
          .text(reservationData.rooms.description, 200, yPos, { width: 300 });

        yPos += 40;
        
        // ✨ FORMATEO SEGURO DE FECHAS (sin conversión UTC)
        const [y1, m1, d1] = reservationData.check_in.split('T')[0].split('-').map(Number);
        const checkInDate = new Date(y1, m1 - 1, d1);
        
        doc
          .text('Check-in:', 50, yPos)
          .text(checkInDate.toLocaleDateString('es-PE', {
            weekday: 'long',
            year: 'numeric',
            month: 'long',
            day: 'numeric'
          }), 200, yPos);

        yPos += 15;
        doc
          .fontSize(9)
          .fillColor('#6b7280')
          .text('(A partir de las 14:00 hrs)', 200, yPos);

        yPos += 25;
        
        const [y2, m2, d2] = reservationData.check_out.split('T')[0].split('-').map(Number);
        const checkOutDate = new Date(y2, m2 - 1, d2);
        
        doc
          .fontSize(11)
          .fillColor('#374151')
          .text('Check-out:', 50, yPos)
          .text(checkOutDate.toLocaleDateString('es-PE', {
            weekday: 'long',
            year: 'numeric',
            month: 'long',
            day: 'numeric'
          }), 200, yPos);

        yPos += 15;
        doc
          .fontSize(9)
          .fillColor('#6b7280')
          .text('(Hasta las 12:00 hrs)', 200, yPos);

        yPos += 25;
        const nights = this.calculateNights(reservationData.check_in, reservationData.check_out);
        doc
          .fontSize(11)
          .fillColor('#374151')
          .text('Número de noches:', 50, yPos)
          .text(nights.toString(), 200, yPos);

        yPos += 20;
        doc
          .text('Número de huéspedes:', 50, yPos)
          .text(reservationData.guests.toString(), 200, yPos);

        // Línea separadora
        yPos += 30;
        doc
          .moveTo(50, yPos)
          .lineTo(550, yPos)
          .stroke('#e5e7eb');

        // Sección: Resumen de Pago
        yPos += 20;
        doc
          .fontSize(14)
          .fillColor('#2563eb')
          .text('RESUMEN DE PAGO', 50, yPos);

        yPos += 25;
        doc
          .fontSize(11)
          .fillColor('#374151')
          .text('Precio por noche:', 50, yPos)
          .text(`S/ ${reservationData.rooms.price_per_night.toFixed(2)}`, 450, yPos);

        yPos += 20;
        doc
          .text(`${nights} ${nights === 1 ? 'noche' : 'noches'}:`, 50, yPos)
          .text(`S/ ${reservationData.total_amount.toFixed(2)}`, 450, yPos);

        // Total destacado
        yPos += 30;
        doc
          .fontSize(16)
          .fillColor('#2563eb')
          .text('TOTAL:', 50, yPos)
          .text(`S/ ${reservationData.total_amount.toFixed(2)}`, 450, yPos);

        if (payment) {
          yPos += 25;
          doc
            .fontSize(10)
            .fillColor('#6b7280')
            .text(`Método de pago: ${payment.method.toUpperCase()}`, 50, yPos)
            .text(`Ref: ${payment.transaction_ref}`, 50, yPos + 15);
        }

        // Footer
        yPos = 700;
        doc
          .fontSize(10)
          .fillColor('#6b7280')
          .text('_______________________________________________________________', 50, yPos)
          .text('Gracias por elegir Hotel Los Andes', 50, yPos + 20, { align: 'center' })
          .text('Para cualquier consulta, contáctanos:', 50, yPos + 35, { align: 'center' })
          .text('info@hotellosandes.com | +51 123 456 789', 50, yPos + 50, { align: 'center' });

        doc.end();
      } catch (error) {
        reject(error);
      }
    });
  }

  private getRoomTypeName(type: string): string {
    const types: Record<string, string> = {
      single: 'Individual',
      double: 'Doble',
      suite: 'Suite Ejecutiva'
    };
    return types[type] || type;
  }

  private calculateNights(checkIn: string, checkOut: string): number {
    // ✨ CÁLCULO SEGURO SIN CONVERSIÓN UTC
    const start = checkIn.split('T')[0];
    const end = checkOut.split('T')[0];
    
    const [y1, m1, d1] = start.split('-').map(Number);
    const [y2, m2, d2] = end.split('-').map(Number);
    
    const date1 = new Date(y1, m1 - 1, d1);
    const date2 = new Date(y2, m2 - 1, d2);
    
    const diff = date2.getTime() - date1.getTime();
    return Math.ceil(diff / (1000 * 60 * 60 * 24));
  }
} 