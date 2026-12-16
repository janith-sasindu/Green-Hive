import { LookupOptions, Resolver, lookup as osLookup } from 'dns';
import net from 'net';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';

dotenv.config();

const dbHost = process.env.DB_HOST || 'localhost';
const dbPort = Number(process.env.DB_PORT) || 3306;

const publicDnsResolver = new Resolver();
publicDnsResolver.setServers(['8.8.8.8', '1.1.1.1']);

/**
 * Falls back to public DNS (8.8.8.8 / 1.1.1.1) when Windows local DNS fails to resolve cloud DB hosts.
 */
function lookupWithFallback(
  hostname: string,
  options: LookupOptions,
  callback: (err: NodeJS.ErrnoException | null, address: any, family?: number) => void
) {
  osLookup(hostname, options, (osErr, address, family) => {
    if (!osErr) {
      return callback(null, address, family);
    }

    publicDnsResolver.resolve4(hostname, (dnsErr, addresses) => {
      if (dnsErr || !addresses?.length) {
        return callback(osErr, address, family);
      }
      if ((options as any)?.all) {
        return callback(
          null,
          addresses.map((ip) => ({ address: ip, family: 4 }))
        );
      }
      return callback(null, addresses[0], 4);
    });
  });
}

export const pool = mysql.createPool({
  host: dbHost,
  port: dbPort,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'defaultdb',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  ssl: {
    rejectUnauthorized: false,
  },
  stream: () =>
    net.connect({
      host: dbHost,
      port: dbPort,
      lookup: lookupWithFallback as any,
    }),
});
