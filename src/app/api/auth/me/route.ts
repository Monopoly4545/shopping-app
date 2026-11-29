import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth/session";

import { pool } from "@/lib/db/db";
import { isSameOrigin } from "@/lib/http/same-origin";
import { publishUserEvent } from "@/lib/realtime/events";

export const runtime = "nodejs";

export async function GET() {
  try {
    const user = await getCurrentUser();

    return NextResponse.json({ user });
  } catch (error) {
    console.error("Get current user error:", error);

    return NextResponse.json({ user: null }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Please sign in." }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const fullName = typeof body?.fullName === "string" ? body.fullName.trim() : "";

    if (!fullName || fullName.length > 120) {
      return NextResponse.json(
        { error: "Enter a name between 1 and 120 characters." },
        { status: 400 }
      );
    }

    await pool.query("UPDATE users SET full_name = $1 WHERE id = $2", [
      fullName,
      user.id,
    ]);
    await publishUserEvent(user.id, "account.updated");

    return NextResponse.json({ user: { ...user, fullName } });
  } catch (error) {
    console.error("Profile update error:", error);
    return NextResponse.json({ error: "Unable to save your name." }, { status: 500 });
  }
}
