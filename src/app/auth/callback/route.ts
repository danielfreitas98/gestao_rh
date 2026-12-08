import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { homeForSession } from "@/modules/companies/data/home";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      const destination = await homeForSession(url.searchParams.get("next"), supabase);
      return NextResponse.redirect(new URL(destination, url.origin));
    }
  }

  return NextResponse.redirect(new URL("/login?erro=confirmacao", url.origin));
}
