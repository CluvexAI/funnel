// Shared test fixtures for the Client Portals suites.
import type { NextRequest } from "next/server";
import type { ClientPortal } from "@/lib/client-portals/types";
import { hashCode } from "@/lib/client-portals/codes";
import { mutatePortalsDb } from "@/lib/client-portals/store";

export type NextLikeRequest = NextRequest;

export const TEST_NOW = new Date(2026, 9, 29, 12, 0, 0).getTime();
export const DAY = 86_400_000;

export function portalFixture(overrides: Partial<ClientPortal> = {}): ClientPortal {
  return {
    id: "cp_test",
    agencyId: "agency_demo",
    snapshotId: "snap_blank",
    snapshotVersion: 1,
    firstName: "Asha",
    lastName: "Rao",
    email: "asha@example.com",
    businessName: "Asha's Kitchen",
    niche: "Restaurant & Food",
    phone: "+91 98765 43210",
    website: "https://ashaskitchen.example",
    timezone: "Asia/Kolkata",
    address: "12 MG Road",
    city: "Bengaluru",
    state: "Karnataka",
    country: "India",
    zip: "560001",
    lat: null,
    lng: null,
    googlePlaceId: null,
    includeSampleData: false,
    accountType: "business",
    slug: "ashas-kitchen",
    previousSlugs: [],
    status: "active",
    accessCodeHash: hashCode("482913"),
    accessCodeEnc: "iv:tag:ct",
    codeDigits: 6,
    codeChangedAt: TEST_NOW,
    codeFailedAttempts: 0,
    codeLockedUntil: null,
    ownerFirstLoginAt: null,
    agencyCanReveal: true,
    clientId: null,
    createdBy: "u_admin",
    createdAt: TEST_NOW,
    updatedAt: TEST_NOW,
    deletedAt: null,
    ...overrides,
  };
}

export function seedPortal(overrides: Partial<ClientPortal> = {}): ClientPortal {
  const portal = portalFixture(overrides);
  mutatePortalsDb((db) => {
    db.portals.push(portal);
  });
  return portal;
}
