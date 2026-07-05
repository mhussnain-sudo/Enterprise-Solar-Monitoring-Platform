import { Injectable, HttpException, HttpStatus } from '@nestjs/common';
import axios, { AxiosInstance } from 'axios';
import { DateTime } from 'luxon';
import { ObjectId } from 'bson'; // ✅ For MongoDB-style unique IDs

@Injectable()
export class SolarfusionAlarmsService {
  private readonly BASE_URL =
    process.env.FUSIONSOLAR_BASE_URL 
  private readonly API_ACCOUNT =
    process.env.FUSIONSOLAR_API_ACCOUNT 
  private readonly SYSTEM_CODE =
    process.env.FUSIONSOLAR_SYSTEM_CODE 

  private session: AxiosInstance;
  private token: string | null = null;

  constructor() {
    this.session = axios.create({
      baseURL: this.BASE_URL,
      headers: { 'Content-Type': 'application/json' },
      timeout: 15000,
      withCredentials: true,
      httpsAgent: new (require('https').Agent)({ rejectUnauthorized: false }),
    });
  }

  // ---- 🔐 Login ----
  async loginAndGetToken(): Promise<string> {
    const payload = {
      userName: this.API_ACCOUNT,
      systemCode: this.SYSTEM_CODE,
    };

    const res = await this.session.post(`/thirdData/login`, payload);

    if (res.status === 200 && res.data.failCode === 0) {
      const token =
        res.headers['xsrf-token'] ||
        res.headers['XSRF-TOKEN'] ||
        res.headers['x-xsrf-token'];
      this.token = token;
      return token;
    }

    throw new HttpException('FusionSolar login failed', HttpStatus.BAD_GATEWAY);
  }

  // ---- ⚡ Fetch Alarms ----
  async fetchAlarms(): Promise<any> {
    if (!this.token) {
      await this.loginAndGetToken();
    }

    // ✅ Hardcoded start date (Asia/Karachi)
    const startDate = '2023-06-01T00:00:00';

    // ✅ Current time (Asia/Karachi)
    const endDate = DateTime.now().setZone('Asia/Karachi').toISO();

    // Convert both to UTC milliseconds for API
    const beginTimeMs = DateTime.fromISO(startDate, { zone: 'Asia/Karachi' })
      .toUTC()
      .toMillis();
    const endTimeMs = DateTime.fromISO(endDate, { zone: 'Asia/Karachi' })
      .toUTC()
      .toMillis();

    const headers = {
      'Content-Type': 'application/json',
      'XSRF-TOKEN': this.token,
    };

    const body = {
      language: 'en_US',
      levels: '1,2,3,4',
      stationCodes:
        'NE=50647682,NE=49770493,NE=50548793,NE=50709228,NE=50386088,NE=49786417,NE=50647704,NE=53320621,NE=49739688,NE=50629050,NE=49771922,NE=53278269,NE=50883026,NE=50613554,NE=50308545,NE=49761765,NE=50614193,NE=50613617,NE=50411123,NE=50364170,NE=50752321,NE=49770101,NE=51173154,NE=50418165,NE=50462681,NE=50432476',
      beginTime: beginTimeMs,
      endTime: endTimeMs,
    };

    try {
      const res = await this.session.post(`/thirdData/getAlarmList`, body, {
        headers,
      });

      if (res.status === 200) {
        if (res.data.failCode === 305) {
          // 🔁 Token expired → relogin + retry
          this.token = null;
          await this.loginAndGetToken();
          return this.fetchAlarms();
        }

        // ✅ Add _id and formatted date without altering structure
        if (res.data.data && Array.isArray(res.data.data)) {
          res.data.data = res.data.data.map((alarm) => ({
            _id: new ObjectId().toHexString(), // MongoDB-like unique ID
            ...alarm,
            raiseTimeFormatted: DateTime.fromMillis(alarm.raiseTime, {
              zone: 'utc',
            })
              .setZone('Asia/Karachi')
              .toFormat('yyyy-MM-dd HH:mm:ss'),
          }));
        }

        return res.data;
      }

      throw new HttpException('Error fetching alarms', HttpStatus.BAD_GATEWAY);
    } catch (error) {
      throw new HttpException(
        `FusionSolar API error: ${error.message}`,
        HttpStatus.BAD_GATEWAY,
      );
    }
  }
}
