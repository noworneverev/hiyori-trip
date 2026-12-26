import { Trip } from '../types/itinerary';
import { HOKURIKU_CHUBU_9DAYS_TRIP } from './hokurikuMasterpieceTrip';

// Active user trips library: Only Hokuriku masterpiece by default!
// Full multi-city templates live in ./tripTemplates.ts so initial boot never bundles them.
export const PRESET_TRIPS: Trip[] = [
  HOKURIKU_CHUBU_9DAYS_TRIP,
];
