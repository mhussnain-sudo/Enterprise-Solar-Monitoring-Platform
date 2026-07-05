// filepath: /home/soul00/Downloads/Jahan/Solar-Flux-NestJS/src/db/db.service.ts
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Connection, createConnection } from 'mongoose';

@Injectable()
export class DbService {
  private connections: { [key: string]: Connection } = {};
  private baseUri: string;

  constructor(private readonly configService: ConfigService) {
    const uri = this.configService.get<string>('mongoUri');
    if (!uri) {
      throw new Error('mongoUri is not defined in the configuration');
    }
    this.baseUri = uri;
  }

  getConnection(databaseName: string): Connection {
    if (!this.connections[databaseName]) {
      const uri = `${this.baseUri.replace(/\/$/, '/')}shams_${databaseName}?authSource=admin`; // Construct the full URI
      console.log(`Connecting to ${uri}`);
      this.connections[databaseName] = createConnection(uri);
    }
    console.log('Using existing connection for:', databaseName);
    return this.connections[databaseName];
  }
}
