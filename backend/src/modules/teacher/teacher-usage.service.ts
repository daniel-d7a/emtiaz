import { Injectable } from '@nestjs/common';
import { db } from '../../db';
import type { Country, Currency } from '../../../shared/api';
import { countryCurrency } from '../../lib/phone';
import {
  countTeacherActiveGroups,
  countTeacherMonthlyGoogleMeetSessions,
  findActiveTeacherStudentIds,
  findActiveTeacherSubscription,
  findTeacherCountryAndReferral,
  hasTeacherPaidSubscription,
  sumTeacherStorageBytes,
} from './teacher-usage.queries';

/** Computes teacher plan usage metrics and reads subscription/account state. */
@Injectable()
export class TeacherUsageService {
  getActiveStudentIds(teacherId: string): Promise<Set<string>> {
    return findActiveTeacherStudentIds(teacherId);
  }

  async calculateActiveStudentCount(teacherId: string): Promise<number> {
    const activeIds = await findActiveTeacherStudentIds(teacherId);
    return activeIds.size;
  }

  calculateUsedStorageBytes(teacherId: string): Promise<number> {
    return sumTeacherStorageBytes(teacherId);
  }

  calculateActiveGroupCount(teacherId: string): Promise<number> {
    return countTeacherActiveGroups(teacherId);
  }

  /** Automated Google Meet sessions created in the current UTC calendar month. */
  calculateMonthlyGoogleMeetSessionsCount(teacherId: string): Promise<number> {
    return countTeacherMonthlyGoogleMeetSessions(teacherId);
  }

  hasPaidSubscription(teacherId: string, txOrDb: any = db): Promise<boolean> {
    return hasTeacherPaidSubscription(teacherId, txOrDb);
  }

  getActiveSubscription(teacherId: string, txOrDb: any = db) {
    return findActiveTeacherSubscription(teacherId, txOrDb);
  }

  async getTeacherCountryCurrency(
    teacherId: string,
    txOrDb: any = db,
  ): Promise<{ country: Country; currency: Currency; referralCode: string | null }> {
    const teacherUser = await findTeacherCountryAndReferral(teacherId, txOrDb);
    const country: Country = (teacherUser?.country as Country) ?? 'OM';
    const currency: Currency = countryCurrency(country);
    return { country, currency, referralCode: teacherUser?.referralCode ?? null };
  }
}
