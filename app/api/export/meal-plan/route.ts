import { NextRequest, NextResponse } from "next/server";
import { createServer } from "@/lib/supabase/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { MealPlanDocument, MealPlanPDFData, buildMealPlanPDFData } from "@/lib/pdf/meal-plan";
import { Resend } from "resend";
import React from "react";

async function buildPDFData(planId: string): Promise<MealPlanPDFData | null> {
  const supabase = await createServer();

  const { data: plan } = await supabase
    .from("meal_plans")
    .select("*, client:clients(*)")
    .eq("id", planId)
    .single();

  if (!plan) return null;

  const { data: entries } = await supabase
    .from("meal_plan_entries")
    .select("*, recipe:recipes(*, recipe_ingredients(*, ingredient:ingredients(*))), ingredient:ingredients(*)")
    .eq("meal_plan_id", planId);

  if (!entries) return null;

  return buildMealPlanPDFData(plan as any, entries as any);
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const planId = searchParams.get("id");

  if (!planId) {
    return NextResponse.json({ error: "Missing plan id" }, { status: 400 });
  }

  const data = await buildPDFData(planId);
  if (!data) {
    return NextResponse.json({ error: "Plan not found" }, { status: 404 });
  }

  const buffer = await renderToBuffer(
    React.createElement(MealPlanDocument, { data }) as any
  );

  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${data.planName.replace(/[^a-zA-Z0-9]/g, "_")}_${data.weekStart}.pdf"`,
    },
  });
}

export async function POST(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const planId = searchParams.get("id");

  if (!planId) {
    return NextResponse.json({ error: "Missing plan id" }, { status: 400 });
  }

  if (!process.env.RESEND_API_KEY) {
    return NextResponse.json({ error: "Email service not configured" }, { status: 500 });
  }

  const data = await buildPDFData(planId);
  if (!data) {
    return NextResponse.json({ error: "Plan not found" }, { status: 404 });
  }

  const supabase = await createServer();
  const { data: plan } = await supabase
    .from("meal_plans")
    .select("*, client:clients(email, name)")
    .eq("id", planId)
    .single();

  const client = (plan as any)?.client;
  const clientEmail: string | undefined = client?.email;
  if (!clientEmail) {
    return NextResponse.json({ error: "Client has no email" }, { status: 400 });
  }

  const buffer = await renderToBuffer(
    React.createElement(MealPlanDocument, { data }) as any
  );

  const resend = new Resend(process.env.RESEND_API_KEY);
  const { error } = await resend.emails.send({
    from: "Meal Prep <noreply@resend.dev>",
    to: clientEmail,
    subject: `Meal Plan: ${data.planName} — Week of ${data.weekStart}`,
    text: `Hi ${client?.name ?? ""},\n\nPlease find attached your meal plan for the week of ${data.weekStart}.\n\nBest regards`,
    attachments: [
      {
        filename: `${data.planName.replace(/[^a-zA-Z0-9]/g, "_")}_${data.weekStart}.pdf`,
        content: Buffer.from(buffer).toString("base64"),
      },
    ],
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
