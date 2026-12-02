import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireRole, type AppRole } from "@/lib/require-role";

const staff: AppRole[] = ["OWNER","ADMIN","PHARMACIST","CASHIER","STOCK_MANAGER","ACCOUNTANT"];
const managers: AppRole[] = ["OWNER","ADMIN","PHARMACIST","STOCK_MANAGER"];

export async function GET() {
  const access=await requireRole(staff);
  if(!access.ok)return NextResponse.json({error:access.message},{status:access.status});
  return NextResponse.json(await prisma.supplier.findMany({orderBy:{name:"asc"}}));
}

export async function POST(request:Request) {
  const access=await requireRole(managers);
  if(!access.ok)return NextResponse.json({error:access.message},{status:access.status});
  let body:Record<string,unknown>;
  try{body=await request.json();}catch{return NextResponse.json({error:"JSON invalide."},{status:400});}
  const name=typeof body.name==="string"?body.name.trim().slice(0,160):"";
  const phone=typeof body.phone==="string"?body.phone.trim().slice(0,40):null;
  const email=typeof body.email==="string"?body.email.trim().slice(0,254):null;
  const address=typeof body.address==="string"?body.address.trim().slice(0,240):null;
  if(!name)return NextResponse.json({error:"Nom du fournisseur requis."},{status:400});
  const supplier=await prisma.$transaction(async tx=>{
    const created=await tx.supplier.create({data:{name,phone:phone||null,email:email||null,address:address||null}});
    await tx.auditLog.create({data:{actorId:access.userId,action:"SUPPLIER_CREATED",entity:"Supplier",entityId:created.id,details:{name}}});
    return created;
  });
  return NextResponse.json(supplier,{status:201});
}
