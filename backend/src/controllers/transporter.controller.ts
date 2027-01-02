import { normalizeVehicleType } from '../config/vehicleTypes';
import { encryptVehiclePlate, decryptVehiclePlate } from '../config/vehiclePlate';
import { Request, Response } from 'express';
import { RowDataPacket, ResultSetHeader } from 'mysql2';
import { pool } from '../config/db';
import { EMAIL_VALIDATION_MESSAGE, isValidEmail, verifyEmailOtpToken } from '../utils/authHelpers';
import {
  ensureTransportLocationColumns,
  findSriLankaCoordinates,
  formatDurationLabel,
  getFastestRouteDistances,
} from '../utils/locationUtils';
import {
  DEFAULT_TRANSPORTER_PROFILE,
  DEFAULT_BANK_DETAILS,
  BANK_DETAILS_MESSAGES,
  POPULAR_SRI_LANKAN_BANKS,
  BANK_ACCOUNT_TYPES,
  DEFAULT_NOTIFICATION_SETTINGS,
  DEFAULT_JOB_METADATA,
  DEFAULT_STAT_FALLBACKS,
  PROFILE_VALIDATION_MESSAGES,
  OFFER_MESSAGES,
  DEFAULT_OFFER_CONSTANTS,
  OFFER_SUBMITTED_CONSTANTS,
  CONFIRM_PICKUP_MESSAGES,
  DEFAULT_PICKUP_CONSTANTS,
  CONFIRM_DELIVERY_MESSAGES,
  DEFAULT_DELIVERY_CONSTANTS,
  SUPPORT_MESSAGES,
  DEFAULT_SUPPORT_CATEGORIES,
  VEHICLE_LICENSE_MESSAGES,
  VEHICLE_TYPE_PRESETS,
  TRANSPORTER_CONTROLLER_MESSAGES,
} from '../data';

export interface AuthenticatedRequest extends Request {
    user?: {
        id: number;
        role: string;
        email: string;
    };
}

let pickupColumnsChecked = false;
export async function ensurePickupColumnsExist(): Promise<void> {
  if (pickupColumnsChecked) return;
  try {
    const [cols] = await pool.query<RowDataPacket[]>(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS 
       WHERE TABLE_SCHEMA = DATABASE() 
         AND TABLE_NAME = 'transport_jobs' 
         AND COLUMN_NAME IN ('pickup_timestamp', 'pickup_notes', 'proof_photo_url')`
    );
    const existing = cols.map((c) => c.COLUMN_NAME);
    if (!existing.includes('pickup_timestamp')) {
      await pool.query(`ALTER TABLE transport_jobs ADD COLUMN pickup_timestamp VARCHAR(100) DEFAULT NULL`);
    }
    if (!existing.includes('pickup_notes')) {
      await pool.query(`ALTER TABLE transport_jobs ADD COLUMN pickup_notes TEXT DEFAULT NULL`);
    }
    if (!existing.includes('proof_photo_url')) {
      await pool.query(`ALTER TABLE transport_jobs ADD COLUMN proof_photo_url TEXT DEFAULT NULL`);
    }
    pickupColumnsChecked = true;
  } catch (err) {
    console.warn('Note: Could not verify transport_jobs pickup columns:', err);
  }
}

let deliveryColumnsChecked = false;
export async function ensureDeliveryColumnsExist(): Promise<void> {
  if (deliveryColumnsChecked) return;
  try {
    const [cols] = await pool.query<RowDataPacket[]>(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS 
       WHERE TABLE_SCHEMA = DATABASE() 
         AND TABLE_NAME = 'transport_jobs' 
         AND COLUMN_NAME IN ('delivery_timestamp', 'delivery_notes', 'delivery_proof_photo_url', 'receiver_name')`
    );
    const existing = cols.map((c) => c.COLUMN_NAME);
    if (!existing.includes('delivery_timestamp')) {
      await pool.query(`ALTER TABLE transport_jobs ADD COLUMN delivery_timestamp VARCHAR(100) DEFAULT NULL`);
    }
    if (!existing.includes('delivery_notes')) {
      await pool.query(`ALTER TABLE transport_jobs ADD COLUMN delivery_notes TEXT DEFAULT NULL`);
    }
    if (!existing.includes('delivery_proof_photo_url')) {
      await pool.query(`ALTER TABLE transport_jobs ADD COLUMN delivery_proof_photo_url TEXT DEFAULT NULL`);
    }
    if (!existing.includes('receiver_name')) {
      await pool.query(`ALTER TABLE transport_jobs ADD COLUMN receiver_name VARCHAR(150) DEFAULT NULL`);
    }
    deliveryColumnsChecked = true;
  } catch (err) {
    console.warn('Note: Could not verify transport_jobs delivery columns:', err);
  }
}

let bankDetailsTableChecked = false;
export async function ensureBankDetailsTableExists(): Promise<void> {
  if (bankDetailsTableChecked) return;
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS transporter_bank_details (
        id INT AUTO_INCREMENT PRIMARY KEY,
        transporter_id INT NOT NULL UNIQUE,
        account_holder_name VARCHAR(150) NOT NULL,
        bank_name VARCHAR(100) NOT NULL,
        branch_name VARCHAR(100) NOT NULL,
        branch_code VARCHAR(20) DEFAULT '014',
        account_number VARCHAR(50) NOT NULL,
        account_type VARCHAR(30) DEFAULT 'Savings',
        is_verified TINYINT(1) DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (transporter_id) REFERENCES users (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    bankDetailsTableChecked = true;
  } catch (err) {
    console.warn('Note: Could not ensure transporter_bank_details table:', err);
  }
}

let supportTicketsTableChecked = false;
export async function ensureSupportTicketsTableExists(): Promise<void> {
  if (supportTicketsTableChecked) return;
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS transporter_support_tickets (
        id INT AUTO_INCREMENT PRIMARY KEY,
        ticket_code VARCHAR(50) NOT NULL UNIQUE,
        transporter_id INT NOT NULL,
        category VARCHAR(100) NOT NULL,
        subject VARCHAR(255) NOT NULL,
        message TEXT NOT NULL,
        related_job_code VARCHAR(50) DEFAULT NULL,
        photo_url TEXT DEFAULT NULL,
        status VARCHAR(50) DEFAULT 'Pending',
        admin_reply TEXT DEFAULT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (transporter_id) REFERENCES users (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    supportTicketsTableChecked = true;
  } catch (err) {
    console.warn('Note: Could not ensure transporter_support_tickets table:', err);
  }
}

let vehicleLicenseTableChecked = false;
export async function ensureVehicleLicenseTableExists(): Promise<void> {
  if (vehicleLicenseTableChecked) return;
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS transporter_vehicle_license (
        id INT AUTO_INCREMENT PRIMARY KEY,
        transporter_id INT NOT NULL UNIQUE,
        license_number VARCHAR(50) NOT NULL,
        license_expiry VARCHAR(50) DEFAULT NULL,
        license_issue_date VARCHAR(50) DEFAULT NULL,
        license_categories TEXT DEFAULT NULL,
        nic_number VARCHAR(50) DEFAULT NULL,
        blood_group VARCHAR(10) DEFAULT NULL,
        license_front_photo_url TEXT DEFAULT NULL,
        license_back_photo_url TEXT DEFAULT NULL,
        license_status VARCHAR(50) DEFAULT NULL,
        vehicle_type VARCHAR(100) DEFAULT NULL,
        vehicle_plate VARCHAR(512) DEFAULT NULL,
        vehicle_make_model VARCHAR(100) DEFAULT NULL,
        vehicle_year VARCHAR(20) DEFAULT NULL,
        vehicle_color VARCHAR(50) DEFAULT NULL,
        max_capacity_kg INT DEFAULT NULL,
        cargo_dimensions VARCHAR(100) DEFAULT NULL,
        fuel_type VARCHAR(50) DEFAULT NULL,
        refrigerated TINYINT(1) DEFAULT 0,
        vehicle_photo_url TEXT DEFAULT NULL,
        revenue_license_no VARCHAR(50) DEFAULT NULL,
        revenue_license_expiry VARCHAR(50) DEFAULT NULL,
        insurance_provider VARCHAR(150) DEFAULT NULL,
        insurance_policy_no VARCHAR(100) DEFAULT NULL,
        insurance_expiry VARCHAR(50) DEFAULT NULL,
        emission_cert_status VARCHAR(50) DEFAULT NULL,
        emission_cert_expiry VARCHAR(50) DEFAULT NULL,
        verification_date VARCHAR(50) DEFAULT NULL,
        verification_status VARCHAR(50) DEFAULT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (transporter_id) REFERENCES users (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    vehicleLicenseTableChecked = true;
  } catch (err) {
    console.warn('Note: Could not ensure transporter_vehicle_license table:', err);
  }
}

/**
 * GET /api/transporter/home
 * Fetches all data required by TransporterHomeScreen
 */
export const getHomeScreenData = async (req: AuthenticatedRequest, res: Response) => {
    try {
        const transporterId = req.user!.id;

        // 1. Fetch Transporter Profile Details joining profile vehicle data
        const [userRows] = await pool.query<RowDataPacket[]>(
            `SELECT u.id, u.name, u.email, u.phone, u.location, u.verified,
                    tp.avatar_url, tp.vehicle_type, tp.vehicle_plate, tp.rating, tp.on_time_rate
             FROM users u
             LEFT JOIN transporter_profiles tp ON u.id = tp.user_id
             WHERE u.id = ? AND u.role = 'transporter'`,
            [transporterId]
        );

        if (userRows.length === 0) {
            return res.status(404).json({ success: false, message: TRANSPORTER_CONTROLLER_MESSAGES.transporterNotFound });
        }

        const user = userRows[0];
        const currentHour = new Date().getHours();
        const greeting =
            currentHour < 12 ? 'Good morning,' : currentHour < 17 ? 'Good afternoon,' : 'Good evening,';

        // 2. Fetch Dashboard Statistics
        const [statsRows] = await pool.query<RowDataPacket[]>(
            `SELECT 
        (SELECT COUNT(*) FROM transport_jobs WHERE status = 'Open') AS openJobsCount,
        (SELECT COUNT(*) FROM transport_jobs WHERE transporter_id = ? AND status IN ('Assigned', 'In Transit')) AS activeJobsCount,
        (SELECT COUNT(*) FROM transport_jobs WHERE transporter_id = ? AND status = 'Delivered') AS completedJobsCount`,
            [transporterId, transporterId]
        );
        const statsData = statsRows[0] || DEFAULT_STAT_FALLBACKS;

        // Query dynamic offers count
        const [offersRows] = await pool.query<RowDataPacket[]>(
            `SELECT COUNT(*) AS count FROM transport_offers WHERE transporter_id = ?`,
            [transporterId]
        );
        const myOffersCount = offersRows.length > 0
            ? Number(offersRows[0].count)
            : DEFAULT_STAT_FALLBACKS.myOffersCount;

        // 3. Fetch Payment Summary
        const [paymentRows] = await pool.query<RowDataPacket[]>(
            `SELECT 
        (SELECT COALESCE(SUM(fee), 0) FROM transport_jobs WHERE transporter_id = ? AND status IN ('Assigned', 'In Transit')) AS pendingRelease,
        (SELECT COALESCE(SUM(amount), 0) FROM payments WHERE payee_id = ? AND payment_type = 'transport_fee' AND status = 'Released' AND MONTH(COALESCE(released_at, held_at)) = MONTH(CURRENT_DATE()) AND YEAR(COALESCE(released_at, held_at)) = YEAR(CURRENT_DATE())) AS thisMonth`,
            [transporterId, transporterId]
        );
        const payments = paymentRows[0] || { pendingRelease: 0, thisMonth: 0 };

        // 4. Fetch Current Active Job
        const [activeJobRows] = await pool.query<RowDataPacket[]>(
            `SELECT 
        tj.id,
        tj.job_code,
        tj.status,
        tj.pickup_location,
        tj.drop_location,
        tj.fee,
        tj.scheduled_date,
        o.product_name,
        o.quantity,
        u_farmer.name AS farmer_name,
        u_farmer.phone AS farmer_phone,
        u_seller.name AS seller_name,
        u_seller.phone AS seller_phone
       FROM transport_jobs tj
       JOIN orders o ON tj.order_id = o.id
       LEFT JOIN users u_farmer ON o.farmer_id = u_farmer.id
       LEFT JOIN users u_seller ON o.seller_id = u_seller.id
       WHERE tj.transporter_id = ? AND tj.status IN ('Assigned', 'In Transit')
       ORDER BY tj.scheduled_date ASC
       LIMIT 1`,
            [transporterId]
        );

        let activeJob = null;
        if (activeJobRows.length > 0) {
            const row = activeJobRows[0];
            const activeSchedule = formatJobSchedule(row.scheduled_date);
            activeJob = {
                id: row.job_code || `#TR-${row.id}`,
                dbId: row.id,
                cropName: row.product_name || '',
                weight: row.quantity ? `${row.quantity} kg` : '',
                status: row.status === 'In Transit' ? 'In Progress' : row.status,
                pickup: row.pickup_location,
                dropoff: row.drop_location,
                distance: 'Approx. 85 km',
                price: `Rs. ${Number(row.fee).toLocaleString()}`,
                farmerName: row.farmer_name || '',
                farmerPhone: row.farmer_phone || '',
                sellerName: row.seller_name || '',
                sellerPhone: row.seller_phone || '',
                pickupDate: activeSchedule.combinedStr,
            };
        }

        // 5. Available Jobs (Top 5 for Home Preview)
        const [availableRows] = await pool.query<RowDataPacket[]>(
            `SELECT 
        tj.id,
        tj.job_code,
        tj.status,
        tj.pickup_location,
        tj.drop_location,
        tj.fee,
        tj.scheduled_date,
        o.product_name,
        o.quantity,
        u_farmer.name AS farmer_name,
        u_farmer.phone AS farmer_phone,
        u_seller.name AS seller_name,
        u_seller.phone AS seller_phone
       FROM transport_jobs tj
       LEFT JOIN orders o ON tj.order_id = o.id
       LEFT JOIN users u_farmer ON o.farmer_id = u_farmer.id
       LEFT JOIN users u_seller ON o.seller_id = u_seller.id
       WHERE tj.status = 'Open'
       ORDER BY tj.created_at DESC
       LIMIT 5`
        );

        const availableJobs = availableRows.map((row) => {
            const schedule = formatJobSchedule(row.scheduled_date);
            return {
                id: row.job_code || `#TR-${row.id}`,
                dbId: row.id,
                cropName: row.product_name || '',
                weight: row.quantity ? `${row.quantity} kg` : '',
                status: 'Open',
                pickup: row.pickup_location,
                pickupLocationDetail: row.pickup_location,
                dropoff: row.drop_location,
                dropoffLocationDetail: row.drop_location,
                price: `Rs. ${Number(row.fee).toLocaleString()}`,
                pickupDate: schedule.dateStr,
                pickupRequiredTime: schedule.timeStr,
                pickupTime: schedule.combinedStr,
                farmerName: row.farmer_name || '',
                farmerPhone: row.farmer_phone || '',
                sellerName: row.seller_name || '',
                sellerPhone: row.seller_phone || '',
                specialInstructions: 'Handle with care. Keep covered during transport.',
            };
        });

        // Formatted Profile for Screen Header & Banner Card
        const profile = {
            name: user.name,
            greeting,
            avatarLetter: user.name ? user.name.charAt(0).toUpperCase() : 'T',
            avatarUri: user.avatar_url || undefined,
            email: user.email,
            phone: user.phone || '',
            vehicleType: user.vehicle_type || '',
            vehiclePlate: decryptVehiclePlate(user.vehicle_plate),
            isVerified: Boolean(user.verified),
            rating: Number(user.rating) || 0,
            completedJobs: Number(statsData.completedJobsCount) || DEFAULT_STAT_FALLBACKS.completedJobsCount,
            onTimeDeliveryRate: user.on_time_rate || '',
            baseLocation: user.location || '',
        };

        const thisMonthAmount = Number(payments.thisMonth) || 0;

        // 2x2 Stats Card Object
        const stats = {
            openJobsCount: Number(statsData.openJobsCount) || DEFAULT_STAT_FALLBACKS.openJobsCount,
            myOffersCount,
            activeJobsCount: Number(statsData.activeJobsCount) || DEFAULT_STAT_FALLBACKS.activeJobsCount,
            thisMonthEarnings:
                thisMonthAmount >= 1000
                    ? `Rs. ${(thisMonthAmount / 1000).toFixed(0)}k`
                    : `Rs. ${thisMonthAmount.toLocaleString()}`,
        };

        // Payment Summary Card Object
        const paymentSummary = {
            pendingRelease: `Rs. ${Number(payments.pendingRelease).toLocaleString()}`,
            thisMonth: `Rs. ${Number(payments.thisMonth).toLocaleString()}`,
        };

        return res.status(200).json({
            success: true,
            data: {
                profile,
                stats,
                activeJob,
                availableJobs,
                paymentSummary,
            },
        });
    } catch (error: any) {
        console.error('Error fetching transporter home data:', error);
        return res.status(500).json({
            success: false,
            message: TRANSPORTER_CONTROLLER_MESSAGES.failedFetchHome,
            error: error.message,
        });
    }
};

// Keep the older status route on the same transition rules as the proof endpoints.
export const updateJobStatus = async (req: AuthenticatedRequest, res: Response) => {
    if (req.body.status === 'In Transit') return confirmJobPickup(req, res);
    if (req.body.status === 'Delivered') return confirmJobDelivery(req, res);
    return res.status(400).json({ success: false, message: 'Use pickup or delivery to update this job.' });
};

async function transitionJob(orderId: number, jobId: number, transporterId: number,
    expected: string, next: string, fields: (string | null)[]) {
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        await conn.query('SELECT id FROM orders WHERE id = ? FOR UPDATE', [orderId]);
        if (next === 'In Transit') {
            const [holds] = await conn.query<RowDataPacket[]>("SELECT id FROM payments WHERE order_id=? AND status='Disputed' FOR UPDATE", [orderId]);
            if (holds.length) { await conn.rollback(); return false; }
        }
        const [result] = await conn.execute<import('mysql2').ResultSetHeader>(
            next === 'In Transit'
                ? "UPDATE transport_jobs SET status = 'In Transit', pickup_timestamp = ?, pickup_notes = ?, proof_photo_url = ? WHERE id = ? AND transporter_id = ? AND status = ?"
                : "UPDATE transport_jobs SET status = 'Delivered', delivery_timestamp = ?, delivery_notes = ?, delivery_proof_photo_url = ?, receiver_name = ? WHERE id = ? AND transporter_id = ? AND status = ?",
            [...fields, jobId, transporterId, expected],
        );
        if (!result.affectedRows) {
            await conn.rollback();
            return false;
        }
        if (next === 'In Transit') {
            await conn.execute("UPDATE orders SET order_status = 'In Transit' WHERE id = ? AND order_status = 'Payment Held'", [orderId]);
        } else {
            await conn.execute("INSERT IGNORE INTO refund_delivery_times (order_id) VALUES (?)",[orderId]);
            await conn.execute("UPDATE payments SET status = 'Released', released_at = CURRENT_TIMESTAMP WHERE order_id = ? AND payment_type = 'transport_fee' AND status = 'Held in Escrow'", [orderId]);
        }
        await conn.commit();
        return true;
    } catch (error) {
        await conn.rollback();
        throw error;
    } finally {
        conn.release();
    }
}

/**
 * PATCH or POST /api/transporter/jobs/:id/pickup
 * Confirms cargo pickup at the farm and transitions status to 'In Transit'
 */
export const confirmJobPickup = async (req: AuthenticatedRequest, res: Response) => {
    try {
        const { id } = req.params;
        const transporterId = req.user!.id;
        const { timestamp, pickupTimestamp, notes, pickupNotes, proofPhotoUri, proofPhotoUrl } = req.body;

        const finalTimestamp = timestamp || pickupTimestamp || new Date().toISOString();
        const finalNotes = notes || pickupNotes || '';
        const finalProofPhoto = proofPhotoUri || proofPhotoUrl || null;

        await ensurePickupColumnsExist();

        // 1. Fetch the target job
        const [jobRows] = await pool.query<RowDataPacket[]>(
            `SELECT 
                tj.id,
                tj.job_code,
                tj.status,
                tj.order_id,
                tj.pickup_location,
                tj.drop_location,
                tj.vehicle_type,
                tj.fee,
                tj.scheduled_date,
                tj.created_at,
                tj.pickup_timestamp,
                tj.pickup_notes,
                tj.proof_photo_url,
                o.order_code,
                o.product_name,
                o.quantity,
                u_farmer.name AS farmer_name,
                u_farmer.phone AS farmer_phone,
                u_farmer.location AS farmer_location,
                u_seller.name AS seller_name,
                u_seller.phone AS seller_phone,
                u_seller.location AS seller_location
            FROM transport_jobs tj
            JOIN orders o ON tj.order_id = o.id
            LEFT JOIN users u_farmer ON o.farmer_id = u_farmer.id
            LEFT JOIN users u_seller ON o.seller_id = u_seller.id
            WHERE (tj.id = ? OR tj.job_code = ?) AND tj.transporter_id = ?`,
            [id, id, transporterId]
        );

        if (jobRows.length === 0) {
            return res.status(404).json({
                success: false,
                message: CONFIRM_PICKUP_MESSAGES.jobNotFound,
            });
        }

        const job = jobRows[0];

        if (!await transitionJob(job.order_id, job.id, transporterId, 'Assigned', 'In Transit',
            [finalTimestamp, finalNotes, finalProofPhoto])) {
            return res.status(409).json({ success: false, message: 'Only an assigned job can be picked up.' });
        }

        const schedule = formatJobSchedule(job.scheduled_date);

        const updatedJob = {
            id: job.job_code || `#TR-${job.id}`,
            dbId: job.id,
            orderId: job.order_id,
            orderCode: job.order_code,
            cropName: job.product_name || '',
            weight: job.quantity ? `${job.quantity} kg` : '',
            status: 'In Progress',
            rawStatus: 'In Transit',
            pickup: job.pickup_location,
            dropoff: job.drop_location,
            distance: 'Approx. 85 km',
            price: `Rs. ${Number(job.fee).toLocaleString()}`,
            rawFee: Number(job.fee),
            vehicleType: job.vehicle_type || '',
            farmerName: job.farmer_name || '',
            farmerPhone: job.farmer_phone || '',
            farmerLocation: job.farmer_location,
            sellerName: job.seller_name || '',
            sellerPhone: job.seller_phone,
            sellerLocation: job.seller_location,
            pickupDate: schedule.combinedStr,
            pickupTimestamp: finalTimestamp,
            pickupNotes: finalNotes || undefined,
            proofPhotoUri: finalProofPhoto || undefined,
            specialInstructions: 'Handle with care. Keep cool. Arrive on schedule for market opening.',
            farmerRating: 0,
            eta: '',
            createdAt: job.created_at,
        };

        return res.status(200).json({
            success: true,
            message: CONFIRM_PICKUP_MESSAGES.success,
            data: updatedJob,
        });
    } catch (error: any) {
        console.error('Error confirming job pickup:', error);
        return res.status(500).json({
            success: false,
            message: CONFIRM_PICKUP_MESSAGES.failedUpdate,
            error: error.message,
        });
    }
};

/**
 * PATCH or POST /api/transporter/jobs/:id/delivery
 * Confirms cargo delivery at the destination, releases payment, and updates status to 'Delivered'
 */
export const confirmJobDelivery = async (req: AuthenticatedRequest, res: Response) => {
    try {
        const { id } = req.params;
        const transporterId = req.user!.id;
        const {
            timestamp,
            deliveryTimestamp,
            receiverName,
            notes,
            deliveryNotes,
            proofPhotoUri,
            deliveryProofPhotoUri,
            proofPhotoUrl,
        } = req.body;

        const finalTimestamp = timestamp || deliveryTimestamp || new Date().toISOString();
        const finalReceiverName = receiverName || DEFAULT_DELIVERY_CONSTANTS.defaultReceiver;
        const finalNotes = notes || deliveryNotes || '';
        const finalProofPhoto = proofPhotoUri || deliveryProofPhotoUri || proofPhotoUrl || null;

        await ensureDeliveryColumnsExist();

        // 1. Fetch the target job
        const [jobRows] = await pool.query<RowDataPacket[]>(
            `SELECT 
                tj.id,
                tj.job_code,
                tj.status,
                tj.order_id,
                tj.pickup_location,
                tj.drop_location,
                tj.vehicle_type,
                tj.fee,
                tj.scheduled_date,
                tj.created_at,
                tj.pickup_timestamp,
                tj.pickup_notes,
                tj.proof_photo_url,
                o.order_code,
                o.product_name,
                o.quantity,
                u_farmer.name AS farmer_name,
                u_farmer.phone AS farmer_phone,
                u_farmer.location AS farmer_location,
                u_seller.name AS seller_name,
                u_seller.phone AS seller_phone,
                u_seller.location AS seller_location
            FROM transport_jobs tj
            JOIN orders o ON tj.order_id = o.id
            LEFT JOIN users u_farmer ON o.farmer_id = u_farmer.id
            LEFT JOIN users u_seller ON o.seller_id = u_seller.id
            WHERE (tj.id = ? OR tj.job_code = ?) AND tj.transporter_id = ?`,
            [id, id, transporterId]
        );

        if (jobRows.length === 0) {
            return res.status(404).json({
                success: false,
                message: CONFIRM_DELIVERY_MESSAGES.jobNotFound,
            });
        }

        const job = jobRows[0];

        if (!await transitionJob(job.order_id, job.id, transporterId, 'In Transit', 'Delivered',
            [finalTimestamp, finalNotes, finalProofPhoto, finalReceiverName])) {
            return res.status(409).json({ success: false, message: 'Confirm pickup before confirming delivery.' });
        }

        const schedule = formatJobSchedule(job.scheduled_date);

        const updatedJob = {
            id: job.job_code || `#TR-${job.id}`,
            dbId: job.id,
            orderId: job.order_id,
            orderCode: job.order_code,
            cropName: job.product_name || '',
            weight: job.quantity ? `${job.quantity} kg` : '',
            status: 'Delivered',
            rawStatus: 'Delivered',
            pickup: job.pickup_location,
            dropoff: job.drop_location,
            distance: 'Approx. 85 km',
            price: `Rs. ${Number(job.fee).toLocaleString()}`,
            rawFee: Number(job.fee),
            vehicleType: job.vehicle_type || '',
            farmerName: job.farmer_name || '',
            farmerPhone: job.farmer_phone || '',
            farmerLocation: job.farmer_location,
            sellerName: job.seller_name || '',
            sellerPhone: job.seller_phone,
            sellerLocation: job.seller_location,
            receiverName: finalReceiverName,
            pickupDate: schedule.combinedStr,
            pickupTimestamp: job.pickup_timestamp || schedule.combinedStr,
            pickupNotes: job.pickup_notes || undefined,
            proofPhotoUri: job.proof_photo_url || undefined,
            deliveryTimestamp: finalTimestamp,
            deliveryNotes: finalNotes || undefined,
            deliveryProofPhotoUri: finalProofPhoto || undefined,
            specialInstructions: 'Handle with care. Keep cool. Arrive on schedule for market opening.',
            farmerRating: 0,
            eta: 'Delivered',
            createdAt: job.created_at,
        };

        return res.status(200).json({
            success: true,
            message: CONFIRM_DELIVERY_MESSAGES.success,
            data: updatedJob,
        });
    } catch (error: any) {
        console.error('Error confirming job delivery:', error);
        return res.status(500).json({
            success: false,
            message: CONFIRM_DELIVERY_MESSAGES.failedUpdate,
            error: error.message,
        });
    }
};

/**
 * Helper to format date strings for Available Jobs
 */
function formatJobSchedule(date: Date | string | null | undefined): {
  dateStr: string;
  timeStr: string;
  combinedStr: string;
} {
  if (!date) {
    return {
      dateStr: 'Tomorrow',
      timeStr: '07:00 AM',
      combinedStr: DEFAULT_JOB_METADATA.defaultScheduledDate,
    };
  }
  const d = new Date(date);
  if (isNaN(d.getTime())) {
    return {
      dateStr: 'Tomorrow',
      timeStr: '07:00 AM',
      combinedStr: DEFAULT_JOB_METADATA.defaultScheduledDate,
    };
  }
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const dateStr = `${year}-${month}-${day}`;
  const timeStr = d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  return {
    dateStr,
    timeStr,
    combinedStr: `${dateStr} · ${timeStr}`,
  };
}

/**
 * GET /api/transporter/jobs/available
 * Fetches all available transport jobs ready for bids / assignment
 */
export const getAvailableJobs = async (req: Request, res: Response) => {
  try {
    await ensureTransportLocationColumns();
    const { search, area, minPrice, maxPrice, sortBy, lat, lng, radiusKm } = req.query;

    const userLat = lat !== undefined && lat !== '' ? Number(lat) : NaN;
    const userLng = lng !== undefined && lng !== '' ? Number(lng) : NaN;
    const hasValidLocation =
      Number.isFinite(userLat) &&
      Number.isFinite(userLng) &&
      userLat >= -90 &&
      userLat <= 90 &&
      userLng >= -180 &&
      userLng <= 180;
    const parsedRadius =
      radiusKm !== undefined && radiusKm !== '' ? Number(radiusKm) : NaN;
    const hasRadiusFilter =
      hasValidLocation && Number.isFinite(parsedRadius) && parsedRadius > 0;

    let query = `
      SELECT 
        tj.id,
        tj.job_code,
        tj.status,
        tj.pickup_location,
        tj.drop_location,
        tj.pickup_lat,
        tj.pickup_lng,
        tj.drop_lat,
        tj.drop_lng,
        tj.vehicle_type,
        tj.fee,
        tj.scheduled_date,
        tj.created_at,
        o.id AS order_id,
        o.product_name,
        o.quantity,
        u_farmer.name AS farmer_name,
        u_farmer.phone AS farmer_phone,
        u_seller.name AS seller_name,
        u_seller.phone AS seller_phone
      FROM transport_jobs tj
      JOIN orders o ON tj.order_id = o.id
      LEFT JOIN users u_farmer ON o.farmer_id = u_farmer.id
      LEFT JOIN users u_seller ON o.seller_id = u_seller.id
      WHERE tj.status = 'Open'
    `;

    const params: any[] = [];

    // Search query filter (crop, pickup, dropoff, farmer name)
    if (search && typeof search === 'string' && search.trim() !== '') {
      const searchTerm = `%${search.trim()}%`;
      query += ` AND (
        o.product_name LIKE ? OR 
        tj.pickup_location LIKE ? OR 
        tj.drop_location LIKE ? OR 
        u_farmer.name LIKE ?
      )`;
      params.push(searchTerm, searchTerm, searchTerm, searchTerm);
    }

    // Selected area filter (pickup or dropoff location)
    if (area && typeof area === 'string' && area.trim() !== '') {
      const areaTerm = `%${area.trim()}%`;
      query += ` AND (tj.pickup_location LIKE ? OR tj.drop_location LIKE ?)`;
      params.push(areaTerm, areaTerm);
    }

    // Min price filter
    if (minPrice && !isNaN(Number(minPrice))) {
      query += ` AND tj.fee >= ?`;
      params.push(Number(minPrice));
    }

    // Max price filter
    if (maxPrice && !isNaN(Number(maxPrice))) {
      query += ` AND tj.fee <= ?`;
      params.push(Number(maxPrice));
    }

    // Sorting
    if (sortBy === 'price_asc') {
      query += ` ORDER BY tj.fee ASC`;
    } else if (sortBy === 'price_desc') {
      query += ` ORDER BY tj.fee DESC`;
    } else if (sortBy === 'date_asc') {
      query += ` ORDER BY tj.scheduled_date ASC`;
    } else {
      query += ` ORDER BY tj.created_at DESC`;
    }

    const [rows] = await pool.query<RowDataPacket[]>(query, params);

    const routeDistances = hasValidLocation
      ? await getFastestRouteDistances(
          { lat: userLat, lng: userLng },
          rows.map((row) =>
            row.pickup_lat != null && row.pickup_lng != null
              ? { lat: Number(row.pickup_lat), lng: Number(row.pickup_lng) }
              : findSriLankaCoordinates(row.pickup_location)
          )
        )
      : [];

    let availableJobs = rows.map((row, index) => {
      const schedule = formatJobSchedule(row.scheduled_date);
      const routeInfo = hasValidLocation ? routeDistances[index] ?? null : null;
      const distanceKm = routeInfo ? routeInfo.distanceKm : null;
      const durationMinutes = routeInfo ? routeInfo.durationMinutes : null;
      const distanceType = routeInfo ? routeInfo.source : undefined;
      const durationLabel = formatDurationLabel(durationMinutes);

      return {
        id: row.job_code || `#TR-${row.id}`,
        dbId: row.id,
        orderId: row.order_id,
        cropName: row.product_name || '',
        weight: row.quantity ? `${row.quantity} kg` : '',
        status: 'Open',
        pickup: row.pickup_location,
        pickupLocationDetail: row.pickup_location,
        dropoff: row.drop_location,
        dropoffLocationDetail: row.drop_location,
        pickupDate: schedule.dateStr,
        pickupRequiredTime: schedule.timeStr,
        pickupTime: schedule.combinedStr,
        price: `Rs. ${Number(row.fee).toLocaleString()}`,
        rawFee: Number(row.fee),
        distance:
          distanceKm !== null
            ? `${distanceKm} km${distanceType === 'route' ? ' route' : ''}${durationLabel ? ` (~${durationLabel})` : ''}`
            : 'Approx. 95 km',
        distanceKm,
        durationMinutes,
        distanceType,
        vehicleType: row.vehicle_type || '',
        farmerName: row.farmer_name || '',
        farmerPhone: row.farmer_phone || '',
        sellerName: row.seller_name || '',
        sellerPhone: row.seller_phone || '',
        specialInstructions: 'Handle with care. Keep covered during transport.',
        farmerRating: 0,
        urgent: DEFAULT_JOB_METADATA.urgent,
        featured: DEFAULT_JOB_METADATA.featured,
        tags: DEFAULT_JOB_METADATA.tags,
        createdAt: row.created_at,
      };
    });

    const compareNearest = (
      a: (typeof availableJobs)[number],
      b: (typeof availableJobs)[number]
    ) => {
      if (a.distanceKm === null && b.distanceKm === null) return 0;
      if (a.distanceKm === null) return 1;
      if (b.distanceKm === null) return -1;
      return a.distanceKm - b.distanceKm;
    };

    if (hasRadiusFilter) {
      const inRadiusJobs = availableJobs
        .filter((job) => job.distanceKm !== null && job.distanceKm <= parsedRadius)
        .sort(compareNearest);

      const outsideRadiusJobs = availableJobs
        .filter((job) => job.distanceKm === null || job.distanceKm > parsedRadius)
        .sort(compareNearest);

      return res.status(200).json({
        success: true,
        totalCount: inRadiusJobs.length,
        data: inRadiusJobs,
        outsideRadiusJobs,
        radiusApplied: true,
        radiusKm: parsedRadius,
        inRadiusCount: inRadiusJobs.length,
        outsideRadiusCount: outsideRadiusJobs.length,
      });
    }

    if (sortBy === 'nearest' || (hasValidLocation && !sortBy)) {
      availableJobs.sort(compareNearest);
    }

    return res.status(200).json({
      success: true,
      totalCount: availableJobs.length,
      data: availableJobs,
      outsideRadiusJobs: [],
      radiusApplied: false,
    });
  } catch (error: any) {
    console.error('Error fetching available jobs:', error);
    return res.status(500).json({
      success: false,
      message: TRANSPORTER_CONTROLLER_MESSAGES.failedFetchAvailableJobs,
      error: error.message,
    });
  }
};

/**
 * GET /api/transporter/jobs/:id
 * Fetches single job details including submitted offers
 */
export const getJobById = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 
        tj.id,
        tj.job_code,
        tj.status,
        tj.pickup_location,
        tj.drop_location,
        tj.vehicle_type,
        tj.fee,
        tj.scheduled_date,
        tj.created_at,
        o.id AS order_id,
        o.order_code,
        o.product_name,
        o.quantity,
        o.unit_price,
        o.total_amount,
        u_farmer.name AS farmer_name,
        u_farmer.phone AS farmer_phone,
        u_farmer.location AS farmer_location,
        u_seller.name AS seller_name,
        u_seller.phone AS seller_phone,
        u_seller.location AS seller_location
      FROM transport_jobs tj
      JOIN orders o ON tj.order_id = o.id
      LEFT JOIN users u_farmer ON o.farmer_id = u_farmer.id
      LEFT JOIN users u_seller ON o.seller_id = u_seller.id
      WHERE tj.id = ? OR tj.job_code = ?`,
      [id, id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: TRANSPORTER_CONTROLLER_MESSAGES.jobNotFound });
    }

    const row = rows[0];
    const schedule = formatJobSchedule(row.scheduled_date);

    // Fetch offers submitted for this job
    const [offers] = await pool.query<RowDataPacket[]>(
      `SELECT 
        tof.id,
        tof.transporter_id,
        tof.quote_price,
        tof.estimated_delivery,
        tof.notes,
        tof.status,
        tof.created_at,
        u.name AS transporter_name,
        u.phone AS transporter_phone
      FROM transport_offers tof
      JOIN users u ON tof.transporter_id = u.id
      WHERE tof.job_id = ?
      ORDER BY tof.created_at DESC`,
      [row.id]
    );

    const job = {
      id: row.job_code || `#TR-${row.id}`,
      dbId: row.id,
      orderId: row.order_id,
      orderCode: row.order_code,
      cropName: row.product_name || '',
      weight: row.quantity ? `${row.quantity} kg` : '',
      status: row.status,
      pickup: row.pickup_location,
      dropoff: row.drop_location,
      price: `Rs. ${Number(row.fee).toLocaleString()}`,
      rawFee: Number(row.fee),
      vehicleType: row.vehicle_type || '',
      farmerName: row.farmer_name || '',
      farmerPhone: row.farmer_phone || '',
      farmerLocation: row.farmer_location,
      sellerName: row.seller_name || '',
      sellerPhone: row.seller_phone,
      sellerLocation: row.seller_location,
      pickupDate: schedule.dateStr,
      pickupRequiredTime: schedule.timeStr,
      pickupTime: schedule.combinedStr,
      specialInstructions: 'Handle with care. Keep covered during transport.',
      createdAt: row.created_at,
      offers: offers.map((o) => ({
        id: o.id,
        transporterId: o.transporter_id,
        transporterName: o.transporter_name,
        quotePrice: `Rs. ${Number(o.quote_price).toLocaleString()}`,
        estimatedDelivery: o.estimated_delivery,
        notes: o.notes,
        status: o.status,
        createdAt: o.created_at,
      })),
    };

    return res.status(200).json({
      success: true,
      data: job,
    });
  } catch (error: any) {
    console.error('Error fetching job details:', error);
    return res.status(500).json({
      success: false,
      message: TRANSPORTER_CONTROLLER_MESSAGES.failedFetchJobDetails,
      error: error.message,
    });
  }
};

/**
 * POST /api/transporter/jobs/:id/offers
 * Transporter submits a custom quotation/bid for an available job
 */
export const submitJobOffer = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const transporterId = req.user!.id;
    const { quotePrice, estimatedDelivery, notes } = req.body;

    if (!quotePrice) {
      return res.status(400).json({
        success: false,
        message: OFFER_MESSAGES.missingQuotePrice,
      });
    }

    const numericPrice = typeof quotePrice === 'number'
      ? quotePrice
      : parseFloat(String(quotePrice).replace(/[^0-9.]/g, ''));

    if (isNaN(numericPrice) || numericPrice <= 0) {
      return res.status(400).json({
        success: false,
        message: OFFER_MESSAGES.invalidQuotePrice,
      });
    }

    // 1. Verify job exists and is still open
    const [jobRows] = await pool.query<RowDataPacket[]>(
      `SELECT id, status, job_code FROM transport_jobs WHERE id = ? OR job_code = ?`,
      [id, id]
    );

    if (jobRows.length === 0) {
      return res.status(404).json({ success: false, message: OFFER_MESSAGES.jobNotFound });
    }

    const job = jobRows[0];
    if (job.status !== 'Open') {
      return res.status(400).json({
        success: false,
        message: `${OFFER_MESSAGES.jobNotOpen} (Current status: ${job.status})`,
      });
    }

    // 2. Check for duplicate pending offer
    const [existingOffer] = await pool.query<RowDataPacket[]>(
      `SELECT id FROM transport_offers WHERE job_id = ? AND transporter_id = ? AND status IN ('Submitted', 'Accepted', 'Under Review')`,
      [job.id, transporterId]
    );

    if (existingOffer.length > 0) {
      return res.status(409).json({
        success: false,
        message: OFFER_MESSAGES.duplicateActiveOffer,
      });
    }

    // 3. Insert offer record
    const [insertResult] = await pool.query<ResultSetHeader>(
      `INSERT INTO transport_offers (job_id, transporter_id, quote_price, estimated_delivery, notes, status)
       VALUES (?, ?, ?, ?, ?, 'Submitted')`,
      [
        job.id,
        transporterId,
        numericPrice,
        estimatedDelivery || DEFAULT_OFFER_CONSTANTS.defaultDeliveryWindow,
        notes || '',
      ]
    );

    return res.status(201).json({
      success: true,
      message: OFFER_MESSAGES.submitSuccess,
      data: {
        offerId: insertResult.insertId,
        jobId: job.job_code || `#TR-${job.id}`,
        quotePrice: `Rs. ${numericPrice.toLocaleString()}`,
        status: 'Submitted',
      },
    });
  } catch (error: any) {
    console.error('Error submitting transport offer:', error);
    return res.status(500).json({
      success: false,
      message: TRANSPORTER_CONTROLLER_MESSAGES.failedSubmitOffer,
      error: error.message,
    });
  }
};

/**
 * GET /api/transporter/offers
 * Fetches all transport offers submitted by the logged-in transporter
 */
export const getMyOffers = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const transporterId = req.user!.id;
    const { status } = req.query;

    let query = `
      SELECT 
        tof.id AS offer_id,
        tof.job_id,
        tof.quote_price,
        tof.estimated_delivery,
        tof.notes,
        tof.status AS offer_status,
        tof.created_at AS offer_created_at,
        tj.id AS job_db_id,
        tj.job_code,
        tj.pickup_location,
        tj.drop_location,
        tj.vehicle_type,
        tj.fee AS job_fee,
        tj.scheduled_date,
        tj.status AS job_status,
        o.id AS order_id,
        o.product_name,
        o.quantity,
        u_farmer.name AS farmer_name,
        u_farmer.phone AS farmer_phone,
        u_seller.name AS seller_name,
        u_seller.phone AS seller_phone
      FROM transport_offers tof
      JOIN transport_jobs tj ON tof.job_id = tj.id
      JOIN orders o ON tj.order_id = o.id
      LEFT JOIN users u_farmer ON o.farmer_id = u_farmer.id
      LEFT JOIN users u_seller ON o.seller_id = u_seller.id
      WHERE tof.transporter_id = ?
    `;

    const params: any[] = [transporterId];

    if (status && typeof status === 'string' && status !== 'All') {
      if (status === 'Submitted') {
        query += ` AND tof.status IN ('Submitted', 'Under Review', 'Pending Farmer Approval')`;
      } else if (status === 'Accepted') {
        query += ` AND tof.status = 'Accepted'`;
      } else {
        query += ` AND tof.status = ?`;
        params.push(status);
      }
    }

    query += ` ORDER BY tof.created_at DESC`;

    const [rows] = await pool.query<RowDataPacket[]>(query, params);

    const offers = rows.map((row) => {
      const schedule = formatJobSchedule(row.scheduled_date);
      const createdAtDate = row.offer_created_at ? new Date(row.offer_created_at) : new Date();
      const submittedDate = `${createdAtDate.getFullYear()}-${String(createdAtDate.getMonth() + 1).padStart(2, '0')}-${String(createdAtDate.getDate()).padStart(2, '0')}`;

      return {
        id: row.job_code || `Job #${row.job_id}`,
        offerId: row.offer_id,
        jobId: row.job_id,
        jobCode: row.job_code,
        title: DEFAULT_OFFER_CONSTANTS.defaultTitle,
        cropName: row.product_name || '',
        weight: row.quantity ? `${row.quantity} kg` : '',
        route: `${row.pickup_location} → ${row.drop_location}`,
        quotePrice: `Rs. ${Number(row.quote_price).toLocaleString()}`,
        rawPrice: Number(row.quote_price),
        estimatedDelivery: row.estimated_delivery || schedule.combinedStr,
        notes: row.notes || DEFAULT_OFFER_CONSTANTS.defaultOfferNote,
        submittedDate,
        status: row.offer_status,
        sellerName: row.seller_name || '',
        sellerPhone: row.seller_phone || '',
        farmerName: row.farmer_name || '',
        farmerPhone: row.farmer_phone || '',
        pickupLocation: row.pickup_location,
        dropoffLocation: row.drop_location,
        jobStatus: row.job_status,
      };
    });

    return res.status(200).json({
      success: true,
      data: offers,
      count: offers.length,
    });
  } catch (error: any) {
    console.error('Error fetching transporter offers:', error);
    return res.status(500).json({
      success: false,
      message: TRANSPORTER_CONTROLLER_MESSAGES.failedFetchOffers,
      error: error.message,
    });
  }
};

/**
 * DELETE /api/transporter/offers/:id
 * Transporter withdraws a submitted offer
 */
export const withdrawOffer = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const transporterId = req.user!.id;

    // Search by offer id or matching job_id or job_code
    let [rows] = await pool.query<RowDataPacket[]>(
      `SELECT tof.id, tof.status, tof.job_id, tj.job_code 
       FROM transport_offers tof
       JOIN transport_jobs tj ON tof.job_id = tj.id
       WHERE tof.id = ? AND tof.transporter_id = ?`,
      [id, transporterId]
    );

    // If not found by direct offer id, try by job_id or job_code
    if (rows.length === 0) {
      const cleanId = String(id).replace(/[^0-9]/g, '');
      const jobCode = String(id).trim();

      [rows] = await pool.query<RowDataPacket[]>(
        `SELECT tof.id, tof.status, tof.job_id, tj.job_code 
         FROM transport_offers tof
         JOIN transport_jobs tj ON tof.job_id = tj.id
         WHERE (tof.job_id = ? OR tj.job_code = ? OR tj.id = ?) AND tof.transporter_id = ?`,
        [cleanId || id, jobCode, cleanId || id, transporterId]
      );
    }

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: OFFER_MESSAGES.notFound,
      });
    }

    const offer = rows[0];

    if (offer.status === 'Accepted') {
      return res.status(400).json({
        success: false,
        message: OFFER_MESSAGES.cannotWithdrawAccepted,
      });
    }

    // Delete the offer record
    await pool.query(
      `DELETE FROM transport_offers WHERE id = ? AND transporter_id = ?`,
      [offer.id, transporterId]
    );

    return res.status(200).json({
      success: true,
      message: OFFER_MESSAGES.withdrawSuccess,
      data: {
        offerId: offer.id,
        jobId: offer.job_id,
        jobCode: offer.job_code,
      },
    });
  } catch (error: any) {
    console.error('Error withdrawing transport offer:', error);
    return res.status(500).json({
      success: false,
      message: TRANSPORTER_CONTROLLER_MESSAGES.failedWithdrawOffer,
      error: error.message,
    });
  }
};

/**
 * GET /api/transporter/offers/latest
 * Fetches the latest submitted offer for the logged-in transporter (or for a specific job via ?jobId=...)
 */
export const getLatestOffer = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const transporterId = req.user!.id;
    const { jobId } = req.query;

    let query = `
      SELECT 
        tof.id AS offer_id,
        tof.job_id,
        tof.quote_price,
        tof.estimated_delivery,
        tof.notes,
        tof.status AS offer_status,
        tof.created_at AS offer_created_at,
        tj.id AS job_db_id,
        tj.job_code,
        tj.pickup_location,
        tj.drop_location,
        tj.vehicle_type,
        tj.fee AS job_fee,
        tj.scheduled_date,
        tj.status AS job_status,
        o.id AS order_id,
        o.product_name,
        o.quantity,
        u_farmer.name AS farmer_name,
        u_farmer.phone AS farmer_phone,
        u_seller.name AS seller_name,
        u_seller.phone AS seller_phone
      FROM transport_offers tof
      JOIN transport_jobs tj ON tof.job_id = tj.id
      JOIN orders o ON tj.order_id = o.id
      LEFT JOIN users u_farmer ON o.farmer_id = u_farmer.id
      LEFT JOIN users u_seller ON o.seller_id = u_seller.id
      WHERE tof.transporter_id = ?
    `;

    const params: any[] = [transporterId];

    if (jobId) {
      const cleanJobId = String(jobId).replace(/[^0-9]/g, '');
      const jobCode = String(jobId).trim();
      query += ` AND (tof.job_id = ? OR tj.job_code = ? OR tj.id = ?)`;
      params.push(cleanJobId || jobId, jobCode, cleanJobId || jobId);
    }

    query += ` ORDER BY tof.created_at DESC LIMIT 1`;

    const [rows] = await pool.query<RowDataPacket[]>(query, params);

    if (rows.length === 0) {
      return res.status(200).json({
        success: true,
        data: null,
        message: OFFER_SUBMITTED_CONSTANTS.noOfferFound,
      });
    }

    const row = rows[0];
    const schedule = formatJobSchedule(row.scheduled_date);
    const createdAtDate = row.offer_created_at ? new Date(row.offer_created_at) : new Date();
    const submittedDate = `${createdAtDate.getFullYear()}-${String(createdAtDate.getMonth() + 1).padStart(2, '0')}-${String(createdAtDate.getDate()).padStart(2, '0')}`;

    const offer = {
      id: row.job_code || `Job #${row.job_id}`,
      offerId: row.offer_id,
      jobId: row.job_id,
      jobCode: row.job_code,
      title: DEFAULT_OFFER_CONSTANTS.defaultTitle,
      cropName: row.product_name || '',
      weight: row.quantity ? `${row.quantity} kg` : '',
      route: `${row.pickup_location} → ${row.drop_location}`,
      quotePrice: `Rs. ${Number(row.quote_price).toLocaleString()}`,
      rawPrice: Number(row.quote_price),
      estimatedDelivery: row.estimated_delivery || schedule.combinedStr,
      notes: row.notes || DEFAULT_OFFER_CONSTANTS.defaultOfferNote,
      submittedDate,
      status: row.offer_status,
      statusLabel: `Offer Status: ${row.offer_status === 'Submitted' ? 'Under Review' : row.offer_status}`,
      statusDescription: OFFER_SUBMITTED_CONSTANTS.defaultStatusDescription,
      sellerName: row.seller_name || '',
      farmerName: row.farmer_name || '',
      farmerPhone: row.farmer_phone || '',
      pickupLocation: row.pickup_location,
      dropoffLocation: row.drop_location,
      jobStatus: row.job_status,
    };

    return res.status(200).json({
      success: true,
      data: offer,
    });
  } catch (error: any) {
    console.error('Error fetching latest offer:', error);
    return res.status(500).json({
      success: false,
      message: TRANSPORTER_CONTROLLER_MESSAGES.failedFetchLatestOffer,
      error: error.message,
    });
  }
};


/**
 * GET /api/transporter/jobs/active
 * Fetches the current active job assigned to the logged-in transporter (status: 'Assigned' or 'In Transit')
 */
export const getActiveJob = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const transporterId = req.user!.id;

    await ensurePickupColumnsExist();
    await ensureDeliveryColumnsExist();

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 
        tj.id,
        tj.job_code,
        tj.status,
        tj.pickup_location,
        tj.drop_location,
        tj.vehicle_type,
        tj.fee,
        tj.scheduled_date,
        tj.created_at,
        tj.pickup_timestamp,
        tj.pickup_notes,
        tj.proof_photo_url,
        tj.delivery_timestamp,
        tj.delivery_notes,
        tj.delivery_proof_photo_url,
        tj.receiver_name,
        o.id AS order_id,
        o.order_code,
        o.product_name,
        o.quantity,
        o.unit_price,
        o.total_amount,
        u_farmer.name AS farmer_name,
        u_farmer.phone AS farmer_phone,
        u_farmer.location AS farmer_location,
        u_seller.name AS seller_name,
        u_seller.phone AS seller_phone,
        u_seller.location AS seller_location
      FROM transport_jobs tj
      JOIN orders o ON tj.order_id = o.id
      LEFT JOIN users u_farmer ON o.farmer_id = u_farmer.id
      LEFT JOIN users u_seller ON o.seller_id = u_seller.id
      WHERE tj.transporter_id = ? AND tj.status IN ('Assigned', 'In Transit')
      ORDER BY tj.scheduled_date ASC
      LIMIT 1`,
      [transporterId]
    );

    if (rows.length === 0) {
      return res.status(200).json({
        success: true,
        data: null,
        message: TRANSPORTER_CONTROLLER_MESSAGES.noActiveTrip,
      });
    }

    const row = rows[0];
    const schedule = formatJobSchedule(row.scheduled_date);

    const activeJob = {
      id: row.job_code || `#TR-${row.id}`,
      dbId: row.id,
      orderId: row.order_id,
      orderCode: row.order_code,
      cropName: row.product_name || '',
      weight: row.quantity ? `${row.quantity} kg` : '',
      status: row.status === 'In Transit' ? 'In Progress' : row.status,
      rawStatus: row.status,
      pickup: row.pickup_location,
      dropoff: row.drop_location,
      distance: 'Approx. 85 km',
      price: `Rs. ${Number(row.fee).toLocaleString()}`,
      rawFee: Number(row.fee),
      vehicleType: row.vehicle_type || '',
      farmerName: row.farmer_name || '',
      farmerPhone: row.farmer_phone || '',
      farmerLocation: row.farmer_location,
      sellerName: row.seller_name || '',
      sellerPhone: row.seller_phone,
      sellerLocation: row.seller_location,
      receiverName: row.receiver_name || row.seller_name || undefined,
      pickupDate: schedule.combinedStr,
      pickupTimestamp: row.pickup_timestamp || schedule.combinedStr,
      pickupNotes: row.pickup_notes || undefined,
      proofPhotoUri: row.proof_photo_url || undefined,
      deliveryTimestamp: row.delivery_timestamp || undefined,
      deliveryNotes: row.delivery_notes || undefined,
      deliveryProofPhotoUri: row.delivery_proof_photo_url || undefined,
      specialInstructions: 'Handle with care. Keep cool. Arrive on schedule for market opening.',
      farmerRating: 0,
      eta: '',
      createdAt: row.created_at,
    };

    return res.status(200).json({
      success: true,
      data: activeJob,
    });
  } catch (error: any) {
    console.error('Error fetching active job:', error);
    return res.status(500).json({
      success: false,
      message: TRANSPORTER_CONTROLLER_MESSAGES.failedFetchActiveJob,
      error: error.message,
    });
  }
};


/**
 * GET /api/transporter/profile
 * Fetches the full profile of the logged-in transporter including vehicle and performance stats
 */
export const getProfile = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const transporterId = req.user!.id;

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 
        u.id,
        u.name,
        u.email,
        u.phone,
        u.location,
        u.verified,
        tp.avatar_url,
        tp.vehicle_type,
        tp.vehicle_plate,
        tp.rating,
        tp.on_time_rate,
        (SELECT COUNT(*) FROM transport_jobs WHERE transporter_id = u.id AND status = 'Delivered') AS completed_jobs,
        (SELECT COALESCE(SUM(amount), 0) FROM payments WHERE payee_id = u.id AND payment_type = 'transport_fee' AND status = 'Released') AS total_earnings
      FROM users u
      LEFT JOIN transporter_profiles tp ON u.id = tp.user_id
      WHERE u.id = ? AND u.role = 'transporter'`,
      [transporterId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: TRANSPORTER_CONTROLLER_MESSAGES.transporterNotFound });
    }

    const row = rows[0];
    const currentHour = new Date().getHours();
    const greeting =
      currentHour < 12 ? 'Good morning,' : currentHour < 17 ? 'Good afternoon,' : 'Good evening,';

    const rawEarnings = Number(row.total_earnings) || 0;
    const formattedEarnings =
      rawEarnings >= 1000 ? `Rs. ${(rawEarnings / 1000).toFixed(0)}k` : `Rs. ${rawEarnings.toLocaleString()}`;

    const profile = {
      name: row.name,
      greeting,
      avatarLetter: row.name ? row.name.charAt(0).toUpperCase() : 'T',
      avatarUri: row.avatar_url || undefined,
      email: row.email,
      phone: row.phone || '',
      baseLocation: row.location || '',
      vehicleType: row.vehicle_type || '',
      vehiclePlate: decryptVehiclePlate(row.vehicle_plate),
      isVerified: Boolean(row.verified),
      rating: Number(row.rating) || 0,
      completedJobs: Number(row.completed_jobs) || 0,
      totalEarnings: formattedEarnings,
      onTimeDeliveryRate: row.on_time_rate || '',
    };

    return res.status(200).json({
      success: true,
      data: profile,
    });
  } catch (error: any) {
    console.error('Error fetching profile:', error);
    return res.status(500).json({
      success: false,
      message: TRANSPORTER_CONTROLLER_MESSAGES.failedFetchProfile,
      error: error.message,
    });
  }
};

/**
 * PUT /api/transporter/profile
 * Updates transporter profile contact details, vehicle specifications, and optional avatar
 */
async function vehicleTypeForUpdate(transporterId: number, input: unknown) {
  const normalized = normalizeVehicleType(input);
  if (normalized) return normalized;
  if (typeof input !== 'string') return undefined;
  const trimmed = input.trim();
  if (/^[A-Za-z0-9 &()/-]{2,60}$/.test(trimmed)) return trimmed;
  // An existing custom vehicle type may be retained when saving unrelated fields.
  const [[profile]] = await pool.execute<RowDataPacket[]>(
    'SELECT vehicle_type FROM transporter_profiles WHERE user_id = ?', [transporterId],
  );
  return profile?.vehicle_type === trimmed ? trimmed : undefined;
}

export const updateProfile = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const transporterId = req.user!.id;
    const {
      name,
      phone,
      email,
      emailVerificationToken,
      baseLocation,
      vehicleType,
      vehiclePlate,
      avatarUrl,
      avatarUri,
    } = req.body;

    if (!name || name.trim() === '') {
      return res.status(400).json({ success: false, message: PROFILE_VALIDATION_MESSAGES.missingName });
    }

    if (phone && phone.trim().length < 9) {
      return res.status(400).json({ success: false, message: PROFILE_VALIDATION_MESSAGES.invalidPhone });
    }

    if (email !== undefined && (!isValidEmail(email) || String(email).trim().length > 150)) {
      return res.status(400).json({ success: false, message: EMAIL_VALIDATION_MESSAGE });
    }

    const trimmedName = name.trim();
    const trimmedPhone = phone ? phone.trim() : '';
    const trimmedEmail = email ? String(email).trim().toLowerCase() : '';
    if (trimmedEmail) {
      const [userRows] = await pool.query<RowDataPacket[]>(
        `SELECT email FROM users WHERE id = ? AND role = 'transporter' LIMIT 1`,
        [transporterId]
      );
      const currentEmail = typeof userRows[0]?.email === 'string'
        ? userRows[0].email.trim().toLowerCase()
        : '';
      if (trimmedEmail !== currentEmail) {
        const otpOk = await verifyEmailOtpToken(trimmedEmail, emailVerificationToken);
        if (!otpOk) {
          return res.status(400).json({
            success: false,
            message: 'Please verify your new email address with the OTP before saving changes.',
          });
        }
      }
    }
    const trimmedLocation = baseLocation ? baseLocation.trim() : '';
    const trimmedVehicle = vehicleType == null ? null : await vehicleTypeForUpdate(transporterId, vehicleType);
    if (vehicleType != null && !trimmedVehicle) {
      return res.status(400).json({ success: false, message: 'Choose a valid vehicle type.' });
    }
    const trimmedPlate = vehiclePlate ? vehiclePlate.trim().toUpperCase() : "";

    if (trimmedPlate && !/^[A-Z0-9 -]{3,20}$/.test(trimmedPlate)) return res.status(400).json({ message: "Enter a valid vehicle number." });
    const storedPlate = trimmedPlate ? encryptVehiclePlate(trimmedPlate) : null;

    // 1. Update basic user details in users table
    await pool.query(
      `UPDATE users 
       SET name = ?, phone = COALESCE(?, phone), email = COALESCE(?, email), location = COALESCE(?, location)
       WHERE id = ? AND role = 'transporter'`,
      [trimmedName, trimmedPhone || null, trimmedEmail || null, trimmedLocation, transporterId]
    );

    // 2. Update vehicle specifications & avatar in transporter_profiles table
    const targetAvatar = avatarUrl !== undefined ? avatarUrl : avatarUri;
    if (targetAvatar !== undefined) {
      await pool.query(
        `INSERT INTO transporter_profiles (user_id, avatar_url, vehicle_type, vehicle_plate)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE 
           avatar_url = VALUES(avatar_url),
           vehicle_type = COALESCE(?, vehicle_type),
           vehicle_plate = COALESCE(?, vehicle_plate)`,
        [
          transporterId,
          targetAvatar || null,
          trimmedVehicle,
          storedPlate,
          trimmedVehicle,
          storedPlate,
        ]
      );
    } else {
      await pool.query(
        `INSERT INTO transporter_profiles (user_id, vehicle_type, vehicle_plate)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE 
           vehicle_type = COALESCE(?, vehicle_type),
           vehicle_plate = COALESCE(?, vehicle_plate)`,
        [
          transporterId,
          trimmedVehicle,
          storedPlate,
          trimmedVehicle,
          storedPlate,
        ]
      );
    }

    // Fetch the final avatar_url to return in the response
    const [profRows] = await pool.query<RowDataPacket[]>(
      `SELECT avatar_url, rating, on_time_rate FROM transporter_profiles WHERE user_id = ?`,
      [transporterId]
    );
    const finalProf = profRows[0] || {};

    return res.status(200).json({
      success: true,
      message: TRANSPORTER_CONTROLLER_MESSAGES.profileUpdateSuccess,
      data: {
        name: trimmedName,
        greeting: 'Good morning,',
        avatarLetter: trimmedName.charAt(0).toUpperCase(),
        avatarUri: finalProf.avatar_url || undefined,
        email: trimmedEmail,
        phone: trimmedPhone,
        baseLocation: trimmedLocation,
        vehicleType: trimmedVehicle ?? undefined,
        vehiclePlate: trimmedPlate,
        rating: Number(finalProf.rating) || 0,
        onTimeDeliveryRate: finalProf.on_time_rate || '',
      },
    });
  } catch (error: any) {
    if (error?.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({
        success: false,
        message: 'An account already exists for this email.',
      });
    }
    console.error('Error updating profile:', error);
    return res.status(500).json({
      success: false,
      message: TRANSPORTER_CONTROLLER_MESSAGES.failedUpdateProfile,
      error: error.message,
    });
  }
};

/**
 * POST /api/transporter/profile/avatar
 * Uploads/updates the avatar photo URL for the logged-in transporter
 */
export const updateAvatar = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const transporterId = req.user!.id;
    const { avatarUrl } = req.body;

    if (!avatarUrl || typeof avatarUrl !== 'string') {
      return res.status(400).json({ success: false, message: TRANSPORTER_CONTROLLER_MESSAGES.avatarUrlRequired });
    }

    await pool.query(
      `INSERT INTO transporter_profiles (user_id, avatar_url)
       VALUES (?, ?)
       ON DUPLICATE KEY UPDATE avatar_url = ?`,
      [transporterId, avatarUrl, avatarUrl]
    );

    return res.status(200).json({
      success: true,
      message: TRANSPORTER_CONTROLLER_MESSAGES.avatarUpdateSuccess,
      data: { avatarUrl },
    });
  } catch (error: any) {
    console.error('Error updating avatar:', error);
    return res.status(500).json({
      success: false,
      message: TRANSPORTER_CONTROLLER_MESSAGES.failedUpdateAvatar,
      error: error.message,
    });
  }
};

/**
 * DELETE /api/transporter/profile/avatar
 * Removes the profile picture and restores the default letter avatar
 */
export const removeAvatar = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const transporterId = req.user!.id;

    await pool.query(
      `UPDATE transporter_profiles SET avatar_url = NULL WHERE user_id = ?`,
      [transporterId]
    );

    return res.status(200).json({
      success: true,
      message: TRANSPORTER_CONTROLLER_MESSAGES.avatarRemovedSuccess,
    });
  } catch (error: any) {
    console.error('Error removing avatar:', error);
    return res.status(500).json({
      success: false,
      message: TRANSPORTER_CONTROLLER_MESSAGES.failedRemoveAvatar,
      error: error.message,
    });
  }
};

/**
 * GET /api/transporter/bank-details
 * Fetches payout bank account details of the logged-in transporter
 */
export const getBankDetails = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const transporterId = req.user!.id;

    await ensureBankDetailsTableExists();

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 
        tbd.account_holder_name,
        tbd.bank_name,
        tbd.branch_name,
        tbd.branch_code,
        tbd.account_number,
        tbd.account_type,
        tbd.is_verified,
        u.name AS user_name
      FROM users u
      LEFT JOIN transporter_bank_details tbd ON u.id = tbd.transporter_id
      WHERE u.id = ?`,
      [transporterId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: BANK_DETAILS_MESSAGES.notFound });
    }

    const row = rows[0];
    const isVerified = Boolean(row.is_verified);

    const bankAccount = {
      accountHolderName: row.account_holder_name || row.user_name || '',
      bankName: row.bank_name || '',
      branchName: row.branch_name || '',
      branchCode: row.branch_code || '',
      accountNumber: row.account_number || '',
      accountType: row.account_type || '',
      isVerified: isVerified,
      verificationStatus: isVerified ? 'Verified' : 'Pending',
      payoutMethod: DEFAULT_BANK_DETAILS.payoutMethod,
      notes: DEFAULT_BANK_DETAILS.notes,
    };

    return res.status(200).json({
      success: true,
      message: BANK_DETAILS_MESSAGES.fetchSuccess,
      data: bankAccount,
    });
  } catch (error: any) {
    console.error('Error fetching bank details:', error);
    return res.status(500).json({
      success: false,
      message: BANK_DETAILS_MESSAGES.fetchFailed,
      error: error.message,
    });
  }
};

/**
 * PUT or POST /api/transporter/bank-details
 * Updates payout bank account details of the logged-in transporter
 */
export const updateBankDetails = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const transporterId = req.user!.id;
    const {
      accountHolderName,
      bankName,
      branchName,
      branchCode,
      accountNumber,
      accountType,
    } = req.body;

    if (!accountHolderName || !bankName || !accountNumber) {
      return res.status(400).json({
        success: false,
        message: BANK_DETAILS_MESSAGES.validationError,
      });
    }

    const trimmedAccountNo = accountNumber.toString().trim().replace(/\s+/g, '');
    if (trimmedAccountNo.length < 6) {
      return res.status(400).json({
        success: false,
        message: BANK_DETAILS_MESSAGES.invalidAccountNumber,
      });
    }

    await ensureBankDetailsTableExists();

    const finalBranchName = branchName ? branchName.trim() : "";
    const finalBranchCode = branchCode ? branchCode.trim() : "";
    const finalAccountType = accountType || '';

    await pool.query(
      `INSERT INTO transporter_bank_details (
        transporter_id, account_holder_name, bank_name, branch_name, branch_code, account_number, account_type, is_verified
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 1)
      ON DUPLICATE KEY UPDATE
        account_holder_name = VALUES(account_holder_name),
        bank_name = VALUES(bank_name),
        branch_name = VALUES(branch_name),
        branch_code = VALUES(branch_code),
        account_number = VALUES(account_number),
        account_type = VALUES(account_type),
        is_verified = 1`,
      [
        transporterId,
        accountHolderName.trim(),
        bankName.trim(),
        finalBranchName,
        finalBranchCode,
        trimmedAccountNo,
        finalAccountType,
      ]
    );

    return res.status(200).json({
      success: true,
      message: BANK_DETAILS_MESSAGES.updateSuccess,
      data: {
        accountHolderName: accountHolderName.trim(),
        bankName: bankName.trim(),
        branchName: finalBranchName,
        branchCode: finalBranchCode,
        accountNumber: trimmedAccountNo,
        accountType: finalAccountType,
        isVerified: true,
        verificationStatus: 'Verified',
        payoutMethod: DEFAULT_BANK_DETAILS.payoutMethod,
        notes: DEFAULT_BANK_DETAILS.notes,
      },
    });
  } catch (error: any) {
    console.error('Error updating bank details:', error);
    return res.status(500).json({
      success: false,
      message: BANK_DETAILS_MESSAGES.updateFailed,
      error: error.message,
    });
  }
};

/**
 * GET /api/transporter/notifications
 * Retrieves all notification alerts for the logged-in transporter
 */
export const getNotifications = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const transporterId = req.user!.id;

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT id, title, message, type, is_read, icon_emoji, job_id, created_at
       FROM transporter_notifications
       WHERE transporter_id = ?
       ORDER BY created_at DESC`,
      [transporterId]
    );

    const notifications = rows.map((row) => ({
      id: String(row.id),
      title: row.title,
      message: row.message,
      type: row.type,
      isRead: Boolean(row.is_read),
      iconEmoji:
        row.icon_emoji ||
        (row.type === 'payment'
          ? '💰'
          : row.type === 'pickup'
          ? '📦'
          : row.type === 'request'
          ? '🔔'
          : '🚚'),
      jobId: row.job_id || undefined,
      timestamp: new Date(row.created_at).toLocaleString('en-US', {
        month: 'numeric',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        second: '2-digit',
        hour12: true,
      }),
    }));

    const unreadCount = notifications.filter((n) => !n.isRead).length;

    return res.status(200).json({
      success: true,
      data: notifications,
      unreadCount,
    });
  } catch (error: any) {
    console.error('Error fetching notifications:', error);
    return res.status(500).json({
      success: false,
      message: TRANSPORTER_CONTROLLER_MESSAGES.failedFetchNotifications,
      error: error.message,
    });
  }
};

/**
 * PATCH /api/transporter/notifications/:id/read
 * Marks a specific notification as read
 */
export const markNotificationRead = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const transporterId = req.user!.id;
    const { id } = req.params;

    const [result] = await pool.query<ResultSetHeader>(
      `UPDATE transporter_notifications
       SET is_read = 1
       WHERE id = ? AND transporter_id = ?`,
      [id, transporterId]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: TRANSPORTER_CONTROLLER_MESSAGES.notificationNotFound,
      });
    }

    return res.status(200).json({
      success: true,
      message: TRANSPORTER_CONTROLLER_MESSAGES.notificationMarkedRead,
      data: { id, isRead: true },
    });
  } catch (error: any) {
    console.error('Error marking notification as read:', error);
    return res.status(500).json({
      success: false,
      message: TRANSPORTER_CONTROLLER_MESSAGES.failedUpdateNotification,
      error: error.message,
    });
  }
};

/**
 * PATCH /api/transporter/notifications/read-all
 * Marks all notifications for the logged-in transporter as read
 */
export const markAllNotificationsRead = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const transporterId = req.user!.id;

    const [result] = await pool.query<ResultSetHeader>(
      `UPDATE transporter_notifications
       SET is_read = 1
       WHERE transporter_id = ? AND is_read = 0`,
      [transporterId]
    );

    return res.status(200).json({
      success: true,
      message: TRANSPORTER_CONTROLLER_MESSAGES.allNotificationsMarkedRead,
      data: { updatedCount: result.affectedRows },
    });
  } catch (error: any) {
    console.error('Error marking all notifications as read:', error);
    return res.status(500).json({
      success: false,
      message: TRANSPORTER_CONTROLLER_MESSAGES.failedMarkAllNotificationsRead,
      error: error.message,
    });
  }
};

/**
 * GET /api/transporter/notification-settings
 * Fetches the push notification and sound preferences for the logged-in transporter
 */
export const getNotificationSettings = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const transporterId = req.user!.id;

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT new_jobs_push, current_job_updates_push, offer_status_push, payment_push, sound_and_vibration
       FROM transporter_notification_settings
       WHERE transporter_id = ?`,
      [transporterId]
    );

    if (rows.length === 0) {
      // Return default preferences if not yet configured
      return res.status(200).json({
        success: true,
        data: { ...DEFAULT_NOTIFICATION_SETTINGS },
      });
    }

    const row = rows[0];
    const settings = {
      newJobsPush: Boolean(row.new_jobs_push),
      currentJobUpdatesPush: Boolean(row.current_job_updates_push),
      offerStatusPush: Boolean(row.offer_status_push),
      paymentPush: Boolean(row.payment_push),
      soundAndVibration: Boolean(row.sound_and_vibration),
    };

    return res.status(200).json({
      success: true,
      data: settings,
    });
  } catch (error: any) {
    console.error('Error fetching notification settings:', error);
    return res.status(500).json({
      success: false,
      message: TRANSPORTER_CONTROLLER_MESSAGES.failedFetchNotificationSettings,
      error: error.message,
    });
  }
};

/**
 * PUT /api/transporter/notification-settings
 * Updates the push notification and sound preferences for the logged-in transporter
 */
export const updateNotificationSettings = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const transporterId = req.user!.id;
    const {
      newJobsPush = DEFAULT_NOTIFICATION_SETTINGS.newJobsPush,
      currentJobUpdatesPush = DEFAULT_NOTIFICATION_SETTINGS.currentJobUpdatesPush,
      offerStatusPush = DEFAULT_NOTIFICATION_SETTINGS.offerStatusPush,
      paymentPush = DEFAULT_NOTIFICATION_SETTINGS.paymentPush,
      soundAndVibration = DEFAULT_NOTIFICATION_SETTINGS.soundAndVibration,
    } = req.body;

    await pool.query(
      `INSERT INTO transporter_notification_settings (
        transporter_id,
        new_jobs_push,
        current_job_updates_push,
        offer_status_push,
        payment_push,
        sound_and_vibration
      ) VALUES (?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        new_jobs_push = VALUES(new_jobs_push),
        current_job_updates_push = VALUES(current_job_updates_push),
        offer_status_push = VALUES(offer_status_push),
        payment_push = VALUES(payment_push),
        sound_and_vibration = VALUES(sound_and_vibration)`,
      [
        transporterId,
        newJobsPush ? 1 : 0,
        currentJobUpdatesPush ? 1 : 0,
        offerStatusPush ? 1 : 0,
        paymentPush ? 1 : 0,
        soundAndVibration ? 1 : 0,
      ]
    );

    const updatedSettings = {
      newJobsPush: Boolean(newJobsPush),
      currentJobUpdatesPush: Boolean(currentJobUpdatesPush),
      offerStatusPush: Boolean(offerStatusPush),
      paymentPush: Boolean(paymentPush),
      soundAndVibration: Boolean(soundAndVibration),
    };

    return res.status(200).json({
      success: true,
      message: TRANSPORTER_CONTROLLER_MESSAGES.notificationSettingsUpdateSuccess,
      data: updatedSettings,
    });
  } catch (error: any) {
    console.error('Error updating notification settings:', error);
    return res.status(500).json({
      success: false,
      message: TRANSPORTER_CONTROLLER_MESSAGES.failedUpdateNotificationSettings,
      error: error.message,
    });
  }
};

/**
 * GET /api/transporter/support/tickets
 * Fetches all support tickets/inquiries for the logged-in transporter
 */
export const getSupportTickets = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const transporterId = req.user!.id;
    await ensureSupportTicketsTableExists();

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 
        id,
        ticket_code,
        category,
        subject,
        message,
        related_job_code,
        photo_url,
        status,
        admin_reply,
        created_at
      FROM transporter_support_tickets
      WHERE transporter_id = ?
      ORDER BY created_at DESC`,
      [transporterId]
    );

    const tickets = rows.map((row) => {
      const now = new Date(row.created_at);
      const submittedAt = `${now.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })} · ${now.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
      })}`;

      return {
        id: row.ticket_code || `#SUP-${row.id}`,
        dbId: row.id,
        category: row.category,
        subject: row.subject,
        message: row.message,
        relatedJobId: row.related_job_code || undefined,
        imageUri: row.photo_url || undefined,
        status: row.status,
        submittedAt,
        adminReply: row.admin_reply || undefined,
      };
    });

    return res.status(200).json({
      success: true,
      message: SUPPORT_MESSAGES.fetchSuccess,
      data: tickets,
    });
  } catch (err: any) {
    console.error('Error fetching support tickets:', err);
    return res.status(500).json({
      success: false,
      message: SUPPORT_MESSAGES.failedFetch,
      error: err.message,
    });
  }
};

/**
 * POST /api/transporter/support/tickets
 * Creates a new support ticket / inquiry sent to administrators
 */
export const createSupportTicket = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const transporterId = req.user!.id;
    const {
      category,
      subject,
      message,
      relatedJobId,
      imageUri,
      photoUrl,
    } = req.body;

    if (!subject || !subject.toString().trim()) {
      return res.status(400).json({
        success: false,
        message: SUPPORT_MESSAGES.missingSubject,
      });
    }

    if (!message || !message.toString().trim()) {
      return res.status(400).json({
        success: false,
        message: SUPPORT_MESSAGES.missingMessage,
      });
    }

    await ensureSupportTicketsTableExists();

    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const ticketCode = `#SUP-${randomSuffix}`;
    const finalCategory = category?.trim() || DEFAULT_SUPPORT_CATEGORIES[0].label;
    const finalSubject = subject.trim();
    const finalMessage = message.trim();
    const finalJobCode = relatedJobId?.trim() || null;
    const finalPhoto = imageUri?.trim() || photoUrl?.trim() || null;

    const [result] = await pool.query<ResultSetHeader>(
      `INSERT INTO transporter_support_tickets 
        (ticket_code, transporter_id, category, subject, message, related_job_code, photo_url, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending')`,
      [ticketCode, transporterId, finalCategory, finalSubject, finalMessage, finalJobCode, finalPhoto]
    );

    const now = new Date();
    const submittedAt = `${now.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })} · ${now.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;

    const createdTicket = {
      id: ticketCode,
      dbId: result.insertId,
      category: finalCategory,
      subject: finalSubject,
      message: finalMessage,
      relatedJobId: finalJobCode || undefined,
      imageUri: finalPhoto || undefined,
      status: 'Pending',
      submittedAt,
    };

    return res.status(201).json({
      success: true,
      message: SUPPORT_MESSAGES.submitSuccess,
      data: createdTicket,
    });
  } catch (err: any) {
    console.error('Error submitting support ticket:', err);
    return res.status(500).json({
      success: false,
      message: SUPPORT_MESSAGES.failedSubmit,
      error: err.message,
    });
  }
};

/**
 * GET /api/transporter/vehicle-license
 * Fetches vehicle specifications, license details, and permits for the transporter
 */
export const getVehicleLicense = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const transporterId = req.user!.id;
    await ensureVehicleLicenseTableExists();

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 
        tvl.*,
        u.name AS user_name,
        tp.vehicle_type AS profile_vehicle_type,
        tp.vehicle_plate AS profile_vehicle_plate
       FROM users u
       LEFT JOIN transporter_vehicle_license tvl ON u.id = tvl.transporter_id
       LEFT JOIN transporter_profiles tp ON u.id = tp.user_id
       WHERE u.id = ?`,
      [transporterId]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: VEHICLE_LICENSE_MESSAGES.transporterNotFound,
      });
    }

    const row = rows[0];

    let categories = [] as string[];
    if (row.license_categories) {
      try {
        categories = typeof row.license_categories === 'string'
          ? JSON.parse(row.license_categories)
          : row.license_categories;
      } catch {
        categories = [] as string[];
      }
    }

    const vehicleLicenseData = {
      driverName: row.user_name || '',
      licenseNumber: row.license_number || '',
      licenseExpiry: row.license_expiry || '',
      licenseIssueDate: row.license_issue_date || '',
      licenseCategories: categories,
      nicNumber: row.nic_number || '',
      bloodGroup: row.blood_group || '',
      licenseFrontPhotoUri: row.license_front_photo_url || '',
      licenseBackPhotoUri: row.license_back_photo_url || '',
      licenseStatus: row.license_status || '',

      vehicleType: row.vehicle_type || row.profile_vehicle_type || '',
      vehiclePlate: decryptVehiclePlate(row.profile_vehicle_plate || row.vehicle_plate),
      vehicleMakeModel: row.vehicle_make_model || '',
      vehicleYear: row.vehicle_year || '',
      vehicleColor: row.vehicle_color || '',
      maxCapacityKg: Number(row.max_capacity_kg) || 0,
      cargoDimensions: row.cargo_dimensions || '',
      fuelType: row.fuel_type || '',
      refrigerated: Boolean(row.refrigerated),
      vehiclePhotoUri: row.vehicle_photo_url || '',

      revenueLicenseNo: row.revenue_license_no || '',
      revenueLicenseExpiry: row.revenue_license_expiry || '',
      insuranceProvider: row.insurance_provider || '',
      insurancePolicyNo: row.insurance_policy_no || '',
      insuranceExpiry: row.insurance_expiry || '',
      emissionCertificateStatus: row.emission_cert_status || '',
      emissionCertificateExpiry: row.emission_cert_expiry || '',
      verificationDate: row.verification_date || '',
      verificationStatus: row.verification_status || '',
    };

    return res.status(200).json({
      success: true,
      message: VEHICLE_LICENSE_MESSAGES.fetchSuccess,
      data: vehicleLicenseData,
    });
  } catch (err: any) {
    console.error('Error fetching vehicle and license details:', err);
    return res.status(500).json({
      success: false,
      message: VEHICLE_LICENSE_MESSAGES.failedFetch,
      error: err.message,
    });
  }
};

/**
 * PUT /api/transporter/vehicle-license
 * Updates vehicle specifications and driving license information
 */
export const updateVehicleLicense = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const transporterId = req.user!.id;
    const {
      licenseNumber,
      licenseExpiry,
      vehiclePlate,
      vehicleType,
      vehicleMakeModel,
      maxCapacityKg,
    } = req.body;

    if (!vehiclePlate || !licenseNumber || !vehicleType) {
      return res.status(400).json({
        success: false,
        message: VEHICLE_LICENSE_MESSAGES.missingRequiredSpecs,
      });
    }

    await ensureVehicleLicenseTableExists();

    const finalPlate = vehiclePlate.trim().toUpperCase();
    if (!/^[A-Z0-9 -]{3,20}$/.test(finalPlate)) return res.status(400).json({ message: "Enter a valid vehicle number." });
    const storedPlate = encryptVehiclePlate(finalPlate);
    const finalLicenseNo = licenseNumber.trim().toUpperCase();
    const finalVehicleType = await vehicleTypeForUpdate(transporterId, vehicleType);
    if (!finalVehicleType) return res.status(400).json({ success: false, message: 'Choose a valid vehicle type.' });
    const finalLicenseExpiry = licenseExpiry ? licenseExpiry.trim() : "";
    const finalMakeModel = vehicleMakeModel ? vehicleMakeModel.trim() : "";
    const finalCapacity = parseInt(String(maxCapacityKg), 10) || '';

    // 1. Upsert into transporter_vehicle_license
    await pool.query(
      `INSERT INTO transporter_vehicle_license (
        transporter_id, license_number, license_expiry, vehicle_plate, vehicle_type, vehicle_make_model, max_capacity_kg
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        license_number = VALUES(license_number),
        license_expiry = VALUES(license_expiry),
        vehicle_plate = VALUES(vehicle_plate),
        vehicle_type = VALUES(vehicle_type),
        vehicle_make_model = VALUES(vehicle_make_model),
        max_capacity_kg = VALUES(max_capacity_kg)`,
      [transporterId, finalLicenseNo, finalLicenseExpiry, storedPlate, finalVehicleType, finalMakeModel, finalCapacity]
    );

    // 2. Keep transporter_profiles vehicle_type and vehicle_plate in sync
    await pool.query(
      `INSERT INTO transporter_profiles (user_id, vehicle_type, vehicle_plate)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE
         vehicle_type = VALUES(vehicle_type),
         vehicle_plate = VALUES(vehicle_plate)`,
      [transporterId, finalVehicleType, storedPlate]
    ).catch(() => {});

    return res.status(200).json({
      success: true,
      message: VEHICLE_LICENSE_MESSAGES.updateSuccess,
      data: {
        licenseNumber: finalLicenseNo,
        licenseExpiry: finalLicenseExpiry,
        vehiclePlate: finalPlate,
        vehicleType: finalVehicleType,
        vehicleMakeModel: finalMakeModel,
        maxCapacityKg: finalCapacity,
      },
    });
  } catch (err: any) {
    console.error('Error updating vehicle and license details:', err);
    return res.status(500).json({
      success: false,
      message: VEHICLE_LICENSE_MESSAGES.failedUpdate,
      error: err.message,
    });
  }
};

/**
 * POST or PATCH /api/transporter/vehicle-license/documents
 * Updates document photo URIs (licenseFront, licenseBack, or vehicle)
 */
export const updateVehicleLicenseDocument = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const transporterId = req.user!.id;
    const { target, uri, photoUri, photoUrl } = req.body;

    const finalPhoto = uri || photoUri || photoUrl;
    if (!finalPhoto || !finalPhoto.trim()) {
      return res.status(400).json({
        success: false,
        message: VEHICLE_LICENSE_MESSAGES.missingDocumentPhoto,
      });
    }

    if (!['licenseFront', 'licenseBack', 'vehicle'].includes(target)) {
      return res.status(400).json({
        success: false,
        message: VEHICLE_LICENSE_MESSAGES.invalidTarget,
      });
    }

    await ensureVehicleLicenseTableExists();

    let column = 'vehicle_photo_url';
    if (target === 'licenseFront') column = 'license_front_photo_url';
    if (target === 'licenseBack') column = 'license_back_photo_url';

    await pool.query(
      `UPDATE transporter_vehicle_license 
       SET ${column} = ?
       WHERE transporter_id = ?`,
      [finalPhoto.trim(), transporterId]
    );

    return res.status(200).json({
      success: true,
      message: VEHICLE_LICENSE_MESSAGES.documentUploadSuccess,
      data: {
        target,
        uri: finalPhoto.trim(),
      },
    });
  } catch (err: any) {
    console.error('Error updating document photo:', err);
    return res.status(500).json({
      success: false,
      message: VEHICLE_LICENSE_MESSAGES.failedDocUpload,
      error: err.message,
    });
  }
};
