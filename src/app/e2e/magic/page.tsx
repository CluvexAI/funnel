// /e2e/magic — TEST-ONLY harness for the magic create flow. 404 unless the server
// was started with E2E_TEST_MODE=1 (the Playwright web server does).

import { Suspense } from "react";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { MagicTest } from "@/components/client-portals/magic-test";

async function Gate() {
  await connection();
  if (process.env.E2E_TEST_MODE !== "1") notFound();
  return <MagicTest />;
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <Gate />
    </Suspense>
  );
}
