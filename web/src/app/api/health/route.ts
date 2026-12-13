import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const apiBase = (
    process.env.CENTRAL_API_URL ||
    process.env.NEXT_PUBLIC_CENTRAL_API_URL ||
    "http://localhost:8080"
  ).replace(/\/+$/, "");

  return NextResponse.json({
    status: "online",
    service: "webapp",
    framework: "nextjs",
    server_number: 1,
    central_api_url: apiBase,
  });
}
