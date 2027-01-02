import { vehicleTypes } from "../../../constants/vehicleTypes";
/**
 * Mock Data for Transporter Module
 * Cleanly separated and organized to avoid hardcoding inside UI components.
 */

export interface TransporterProfile {
    name: string;
    greeting: string;
    avatarLetter: string;
    avatarUri?: string;
    email: string;
    phone: string;
    vehicleType: string;
    vehiclePlate: string;
    baseLocation?: string;
    isVerified: boolean;
    rating: number;
    completedJobs: number;
    totalEarnings?: string;
    onTimeDeliveryRate?: string;
}

export interface TransporterStats {
    openJobsCount: number;
    myOffersCount: number;
    activeJobsCount: number;
    thisMonthEarnings: string;
}

export interface ActiveTransportJob {
    id: string;
    dbId?: number | string;
    cropName: string;
    weight: string;
    status: "Assigned" | "In Progress" | "At Pickup" | "In Transit" | "Delivered";
    pickup: string;
    dropoff: string;
    distance: string;
    price: string;
    farmerName: string;
    farmerPhone: string;
    pickupDate: string;
    sellerName?: string;
    sellerPhone?: string;
    specialInstructions?: string;
    proofPhotoUri?: string;
    pickupTimestamp?: string;
    pickupNotes?: string;
    deliveryProofPhotoUri?: string;
    deliveryTimestamp?: string;
    deliveryNotes?: string;
    receiverName?: string;
}

export interface AvailableTransportJob {
    dbId?: number | string;
    id: string;
    cropName: string;
    weight: string;
    status: "Open" | "Assigned";
    pickup: string;
    pickupLocationDetail?: string;
    dropoff: string;
    dropoffLocationDetail?: string;
    pickupDate?: string;
    pickupRequiredTime?: string;
    pickupTime: string;
    price: string;
    distance?: string;
    distanceKm?: number | null;
    durationMinutes?: number | null;
    distanceType?: "route" | "direct";
    farmerName?: string;
    farmerPhone?: string;
    sellerName?: string;
    sellerPhone?: string;
    specialInstructions?: string;
}

export interface TransportOffer {
    id: string;
    cropName: string;
    weight: string;
    route?: string;
    quotePrice: string;
    status: "Submitted" | "Accepted" | "Under Review" | "Declined" | "Pending Farmer Approval" | string;
    title?: string;
    estimatedDelivery?: string;
    notes?: string;
    submittedDate?: string;
    sellerName?: string;
    sellerPhone?: string;
    pickupLocation?: string;
    dropoffLocation?: string;
    distance?: string;
}

export interface PaymentSummaryData {
    pendingRelease: string;
    thisMonth: string;
}

export interface TransporterNotificationItem {
    id: string;
    title: string;
    message: string;
    type: "pickup" | "request" | "payment" | "assignment";
    timestamp?: string;
    isRead?: boolean;
    iconEmoji?: string;
    jobId?: string;
}

/**
 * Logged-in Transporter Profile
 */
export const MOCK_TRANSPORTER_PROFILE: TransporterProfile = {
    name: "Transporter",
    greeting: "",
    avatarLetter: "T",
    email: "",
    phone: "",
    vehicleType: "",
    vehiclePlate: "",
    baseLocation: "",
    isVerified: false,
    rating: 0,
    completedJobs: 0,
    totalEarnings: "",
    onTimeDeliveryRate: "",
};

/**
 * Transporter Dashboard 2x2 Metric Statistics
 */
export const MOCK_TRANSPORTER_STATS: TransporterStats = {
    openJobsCount: 0,
    myOffersCount: 0,
    activeJobsCount: 0,
    thisMonthEarnings: "",
};

/**
 * Current Active Job in Transit
 */
export const MOCK_ACTIVE_JOB: ActiveTransportJob = {
    id: "",
    cropName: "",
    weight: "",
    status: "In Progress",
    pickup: "",
    dropoff: "",
    distance: "",
    price: "",
    farmerName: "",
    farmerPhone: "",
    pickupDate: "",
    sellerName: "",
    specialInstructions: "",
};

/**
 * Available Jobs Open for Transporter Bids
 */
export const EMPTY_AVAILABLE_JOB: AvailableTransportJob = {
    id: "", cropName: "", weight: "", pickup: "", dropoff: "", pickupTime: "", status: "Open", price: "", distance: "",
};

export const MOCK_AVAILABLE_JOBS: AvailableTransportJob[] = [];

/**
 * Transporter's Submitted Bids / Offers
 */
export const MOCK_MY_OFFERS: TransportOffer[] = [];

/**
 * Payment Summary Metrics
 */
export const MOCK_PAYMENT_SUMMARY: PaymentSummaryData = {
    pendingRelease: "Rs. 0",
    thisMonth: "Rs. 0",
};

/**
 * Driver Notifications
 */
export const MOCK_NOTIFICATIONS: TransporterNotificationItem[] = [];

/**
 * Full Notification Page Data
 */
export const MOCK_DETAILED_NOTIFICATIONS: TransporterNotificationItem[] = [];

/**
 * Transporter Phone Notification Settings
 */
export interface TransporterNotificationSettings {
    newJobsPush: boolean;
    currentJobUpdatesPush: boolean;
    offerStatusPush: boolean;
    paymentPush: boolean;
    soundAndVibration: boolean;
}

export const MOCK_TRANSPORTER_NOTIFICATION_SETTINGS: TransporterNotificationSettings = {
    newJobsPush: true,
    currentJobUpdatesPush: true,
    offerStatusPush: true,
    paymentPush: true,
    soundAndVibration: true,
};

/**
 * Transporter Driving License & Vehicle Details
 */
export interface TransporterVehicleAndLicense {
    // Driver's License
    driverName: string;
    licenseNumber: string;
    licenseExpiry: string;
    licenseIssueDate: string;
    licenseCategories: string[];
    nicNumber: string;
    bloodGroup: string;
    licenseFrontPhotoUri?: string;
    licenseBackPhotoUri?: string;
    licenseStatus: "Verified" | "Pending Review" | "Expired";

    // Vehicle Details
    vehicleType: string;
    vehiclePlate: string;
    vehicleMakeModel: string;
    vehicleYear: string;
    vehicleColor: string;
    maxCapacityKg: number;
    cargoDimensions: string;
    fuelType: string;
    refrigerated: boolean;
    vehiclePhotoUri?: string;

    // Legal & Permits
    revenueLicenseNo: string;
    revenueLicenseExpiry: string;
    insuranceProvider: string;
    insurancePolicyNo: string;
    insuranceExpiry: string;
    emissionCertificateStatus: "Passed" | "Pending";
    emissionCertificateExpiry: string;
    verificationDate: string;
    verificationStatus: "Verified" | "Under Review" | "Action Required";
}

export const MOCK_TRANSPORTER_VEHICLE_LICENSE: TransporterVehicleAndLicense = {
    driverName: "",
    licenseNumber: "",
    licenseExpiry: "",
    licenseIssueDate: "",
    licenseCategories: [],
    nicNumber: "",
    bloodGroup: "",
    licenseFrontPhotoUri: "",
    licenseBackPhotoUri: "",
    licenseStatus: "Pending Review",

    vehicleType: "",
    vehiclePlate: "",
    vehicleMakeModel: "",
    vehicleYear: "",
    vehicleColor: "",
    maxCapacityKg: 0,
    cargoDimensions: "",
    fuelType: "",
    refrigerated: false,
    vehiclePhotoUri: "",

    revenueLicenseNo: "",
    revenueLicenseExpiry: "",
    insuranceProvider: "",
    insurancePolicyNo: "",
    insuranceExpiry: "",
    emissionCertificateStatus: "Pending",
    emissionCertificateExpiry: "",
    verificationDate: "",
    verificationStatus: "Under Review",
};



/**
 * Vehicle Presets
 */
export const VEHICLE_PRESETS: string[] = [...vehicleTypes];

export const VEHICLE_TYPE_PRESETS = VEHICLE_PRESETS;

/**
 * Support Problem Categories & Ticket Types
 */
export interface SupportProblemCategory {
    id: string;
    label: string;
    icon: string;
}

export const PROBLEM_CATEGORIES: SupportProblemCategory[] = [
    { id: "payment", label: "Payment & Wallet", icon: "wallet-outline" },
    { id: "trip", label: "Trip & Delivery Issue", icon: "bus-outline" },
    { id: "pickup", label: "Farm Pickup Discrepancy", icon: "cube-outline" },
    { id: "account", label: "Account & Verification", icon: "shield-checkmark-outline" },
    { id: "technical", label: "App Bug / Technical", icon: "bug-outline" },
    { id: "other", label: "Other Inquiry", icon: "help-circle-outline" },
];

export const TRANSPORTER_PROBLEM_CATEGORIES = PROBLEM_CATEGORIES;

export interface SupportTicketItem {
    id: string;
    category: string;
    subject: string;
    message: string;
    imageUri?: string;
    status: "Pending" | "In Review" | "Resolved";
    submittedAt: string;
    adminReply?: string;
}

/**
 * Mock Support Tickets
 */
export const MOCK_SUPPORT_TICKETS: SupportTicketItem[] = [];

/**
 * Transporter Support & Contact Hotline
 */
export interface TransporterSupportContact {
    hotline: string;
    email: string;
    message: string;
}

export const MOCK_TRANSPORTER_SUPPORT_CONTACT: TransporterSupportContact = {
    hotline: "1920",
    email: "support@greenhive.lk",
    message: "For carrier support, contact our 24/7 hotline at 1920 or email support@greenhive.lk",
};

/**
 * Sample / Demo Evidence & Proof Photo URIs
 */
/**
 * Default Offer Notes
 */
export const DEFAULT_OFFER_NOTE =
    "";


/**
 * Transporter Bank Account & Payout Details
 */
export interface TransporterBankAccount {
    accountHolderName: string;
    bankName: string;
    branchName: string;
    branchCode: string;
    accountNumber: string;
    accountType: "Savings" | "Current" | string;
    isVerified: boolean;
    verificationStatus: "Verified" | "Pending" | "Rejected";
    payoutMethod: string;
    notes?: string;
}

export const MOCK_TRANSPORTER_BANK_ACCOUNT: TransporterBankAccount = {
    accountHolderName: "",
    bankName: "",
    branchName: "",
    branchCode: "",
    accountNumber: "",
    accountType: "",
    isVerified: false,
    verificationStatus: "Pending",
    payoutMethod: "",
    notes: "",
};

export const POPULAR_SRI_LANKAN_BANKS: string[] = [
    "Commercial Bank of Ceylon",
    "Bank of Ceylon (BOC)",
    "People's Bank",
    "Hatton National Bank (HNB)",
    "Sampath Bank",
    "Seylan Bank",
    "Nations Trust Bank (NTB)",
    "National Development Bank (NDB)",
    "DFCC Bank",
    "Pan Asia Bank",
];

export const BANK_ACCOUNT_TYPES: string[] = [
    "Savings",
    "Current",
];
