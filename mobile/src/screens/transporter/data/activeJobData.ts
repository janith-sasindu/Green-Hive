/**
 * Transporter Active Job Screen Data & Copy Constants
 * Centralizes header text, card labels, instructions, alert dialogs, and modal copy.
 */

export const ACTIVE_JOB_HEADER = {
  title: "Active Job",
};

export const ACTIVE_JOB_CARDS = {
  farmerPickupTitle: "Farmer / Pickup",
  sellerDeliveryTitle: "Seller / Delivery",
  pickupProofAttached: "Pickup Proof Attached",
  deliveryProofTitle: "Delivery Proof & Handover",
  deliveryNotePrefix: "Note:",
  receivedByPrefix: "Received by:",
  earningsTitle: "Your Earnings",
  escrowNotice: "Fee held until the seller confirms delivery",
  instructionsTitle: "Special Instructions",
  defaultInstructions: "Handle with care. Keep cool. Arrive by 8 AM for market opening.",
};

export const ACTIVE_JOB_ALERTS = {
  signOut: {
    title: "Log Out",
    message: "Are you sure you want to log out of your transporter account?",
    primaryButtonText: "Log Out",
    secondaryButtonText: "Cancel",
  },
};

export const ACTIVE_JOB_NAV_TABS = {
  home: "Home",
  jobs: "Jobs",
  active: "Active",
  profile: "Profile",
};

export const ACTIVE_JOB_MODALS = {
  notificationsTitle: "Notifications",
  viewAllNotifications: "View All Notifications",
  profileTitle: "Driver Profile",
  tripsSummary: (rating: number, count: number) =>
    `⭐ ${rating.toFixed(1)} Rating (${count} Completed Trips)`,
  vehicleSectionTitle: "Registered Vehicle",
  typeLabel: "Type:",
  plateLabel: "Plate:",
  statusLabel: "Status:",
  verifiedStatus: "Green-Hive Verified",
  darkModeTitle: "Dark Mode",
  darkModeActive: "Dark theme is active",
  lightModeActive: "Light theme is active",
  logOutButton: "Log Out of Transporter Account",
};

