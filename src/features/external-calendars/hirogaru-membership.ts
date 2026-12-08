import { appleDevice } from '@/data/external-calendars/apple-device';
import { hirogaruEmulationEnabled, membershipProductIds } from './device-calendar-config';

export async function readHirogaruMembership(): Promise<boolean> {
  return hirogaruEmulationEnabled || appleDevice.getMembership(membershipProductIds);
}
