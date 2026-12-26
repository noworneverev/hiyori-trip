export type CategoryType = 'spot' | 'food' | 'transport' | 'hotel' | 'shopping' | 'activity' | 'other';

export interface ItineraryItem {
  id: string;
  title: string;
  category: CategoryType;
  startTime: string; // "09:00"
  endTime?: string;   // "11:00"
  locationName?: string;
  address?: string;
  lat?: number;
  lng?: number;
  transportNote?: string;
  notes?: string;
  bookingCode?: string;
  cost?: number;
  costPaid?: boolean;
  completed?: boolean;
  memoryPhotos?: string[];
  memoryNotes?: string;
  memoryMood?: string;
  googlePhotosUrl?: string;
  /** Optional weekday closure guard (0=Sun, 1=Mon, ..., 6=Sat) */
  closedDays?: number[];
  /** Optional opening time "HH:MM" for schedule guard */
  openTime?: string;
  /** Optional closing time "HH:MM" for schedule guard */
  closeTime?: string;
}

export interface DayPlan {
  id: string;
  dayNumber: number;
  date: string; // "YYYY-MM-DD"
  theme?: string;
  notes?: string;
  items: ItineraryItem[];
}

export type PackingCategory = 'documents' | 'electronics' | 'clothing' | 'medicine' | 'toiletries' | 'other';

export interface PackingItem {
  id: string;
  name: string;
  category: PackingCategory;
  packed: boolean;
  essential?: boolean;
}

export type PaymentMethod = 'cash' | 'card' | 'ic_card' | 'mobile';
export type ExpenseCategory =
  | 'food'
  | 'transport'
  | 'tickets'
  | 'shopping'
  | 'souvenir'
  | 'gift'
  | 'stay'
  | 'other'
  | (string & {});

export interface ExpenseItem {
  id: string;
  title: string;
  amount: number;
  currency: string;
  exchangeRate?: number;
  convertedAmount?: number;
  category: ExpenseCategory;
  paymentMethod: PaymentMethod;
  date: string;
  dayNumber?: number;
  notes?: string;
  receiptImage?: string; // backwards compatibility
  receiptName?: string;
  receiptImages?: string[]; // multiple receipts support
  paidBy?: string; // name of who paid (e.g. '我', '小明')
  splitWith?: string[]; // names of who splits this expense (e.g. ['我', '小明'])
  isPersonal?: boolean; // if true, treated as private/personal (not split)
  tags?: string[]; // optional user-selected tags for categorizing expenses
  /** Optional multi-day amortization dates ("YYYY-MM-DD"); when >= 2 dates, evenly split across those days in daily views/stats */
  spreadDates?: string[];
}

export type MemoryItemKind = 'photo' | 'stamp';
export type StampCategory = 'station' | 'castle' | 'shrine' | 'spot';
export type StampBlendMode = 'ink' | 'original';

export interface TripMemoryItem {
  id: string;
  imageUrl: string;
  caption?: string;
  spotId?: string;
  spotTitle?: string;
  dayNumber?: number;
  date?: string;
  mood?: string;
  location?: string;
  lat?: number;
  lng?: number;
  googlePhotosUrl?: string;
  driveFileId?: string;
  driveFolderId?: string;
  originalBytes?: number;
  originalWidth?: number;
  originalHeight?: number;
  originalMimeType?: string;
  /** Distinguish standard travel photos from collected physical commemorative stamps */
  kind?: MemoryItemKind;
  /** Physical stamp taxonomy: station (車站章), castle (百名城/續百名城), shrine (御朱印), spot (景點章) */
  stampCategory?: StampCategory;
  /** How the physical stamp is rendered on archival paper: 'ink' (multiply/paper-cleaned) or 'original' */
  stampBlend?: StampBlendMode;
  createdAt: number;
}

export type TodoCategory = 'tickets' | 'transport' | 'booking' | 'preparation' | 'finance' | 'other';

export interface TodoItem {
  id: string;
  title: string;
  completed: boolean;
  category: TodoCategory;
  dueDate?: string;
  notes?: string;
  essential?: boolean;
}

export interface EmergencyContact {
  id: string;
  name: string;
  type: 'police' | 'ambulance' | 'embassy' | 'hotel' | 'insurance' | 'custom';
  phone: string;
  address?: string;
  note?: string;
}

export type CollaboratorRole = 'owner' | 'editor' | 'viewer';
export type GeneralAccessType = 'restricted' | 'link_viewer' | 'link_editor';

export interface CollaboratorMember {
  id: string;
  email: string;
  name?: string;
  role: CollaboratorRole;
  avatar?: string;
  addedAt: number;
}

export type BookingCategory = 'flight' | 'hotel' | 'rail' | 'ticket' | 'connectivity' | 'other';

export interface BookingVoucher {
  id: string;
  category: BookingCategory;
  title: string;
  bookingCode: string;
  secondaryCode?: string;
  provider?: string;
  startDate?: string;
  endDate?: string;
  timeLabel?: string;
  location?: string;
  dayNumber?: number;
  url?: string;
  notes?: string;
  voucherImages?: string[];
  createdAt: number;
  updatedAt?: number;
}

export interface StickyNoteItem {
  id: string;
  category: string;
  label: string;
  content: string;
  createdAt: number;
  updatedAt?: number;
  completed?: boolean;
}

export interface SettlementRecord {
  id: string;
  from: string;
  to: string;
  amount: number;
  currency: string;
  settledAt: number;
  note?: string;
}

export interface Trip {
  id: string;
  title: string;
  destination: string;
  startDate: string; // "YYYY-MM-DD"
  endDate: string;   // "YYYY-MM-DD"
  currency: string;
  budgetTotal: number;
  coverGradient?: string;
  notes?: string;
  days: DayPlan[];
  /** Unscheduled wishlist / rainy-day backup spots (Wanderlog-style pool) */
  wishlist?: ItineraryItem[];
  packingList: PackingItem[];
  todos?: TodoItem[];
  expenses: ExpenseItem[];
  bookings?: BookingVoucher[];
  stickyNotes?: StickyNoteItem[];
  customExpenseCategories?: string[];
  customCategoryLabels?: Record<string, string>;
  customExpenseTags?: string[];
  customExchangeRates?: Record<string, number>;
  emergencyContacts: EmergencyContact[];
  collabId?: string;
  isCollaborative?: boolean;
  ownerId?: string;
  ownerEmail?: string;
  collaborators?: CollaboratorMember[];
  editorEmails?: string[];
  viewerEmails?: string[];
  generalAccess?: GeneralAccessType;
  lastUpdatedBy?: string;
  lastSyncedAt?: number;
  deletedItemIds?: Record<string, number>;
  isSoloTrip?: boolean;
  isSplitEnabled?: boolean;
  splitMembers?: string[];
  settlements?: SettlementRecord[];
  settledTransfers?: Record<string, { settled: boolean; settledAt?: number }>;
  initialCashAmount?: number;
  initialCashCurrency?: string;
  tripMode?: 'planner' | 'memory';
  destinationLat?: number;
  destinationLng?: number;
  memories?: TripMemoryItem[];
  googlePhotosAlbumUrl?: string;
  driveFolderId?: string;
  createdAt: number;
  updatedAt: number;
}
