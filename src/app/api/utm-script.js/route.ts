import { NextResponse } from "next/server";

import { UTM_SCRIPT } from "@/lib/tracking/utm-script-source";

export function GET() {
  return new NextResponse(UTM_SCRIPT, {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
}
