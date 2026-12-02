import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireRole, type AppRole } from "@/lib/require-role";

const staff:AppRole[]=["OWNER","ADMIN","PHARMACIST","CASHIER","ACCOUNTANT"];
const managers:AppRole[]=["OWNER","ADMIN","PHARMACIST","CASHIER"];

export async function GET(request:Request){
 const access=await requireRole(staff);if(!access.ok)return NextResponse.json({error:access.message},{status:access.status});
 const q=(new URL(request.url).searchParams.get("q")||"").trim().slice(0,100);
 const customers=await prisma.customer.findMany({where:q?{OR:[{fullName:{contains:q,mode:"insensitive"}},{phone:{contains:q}}]}:undefined,orderBy:{fullName:"asc"},take:100});
 return NextResponse.json(customers);
}
export async function POST(request:Request){
 const access=await requireRole(managers);if(!access.ok)return NextResponse.json({error:access.message},{status:access.status});
 let body:Record<string,unknown>;try{body=await request.json();}catch{return NextResponse.json({error:"JSON invalide."},{status:400});}
 const fullName=typeof body.fullName==="string"?body.fullName.trim().slice(0,120):"";
 const phone=typeof body.phone==="string"?body.phone.trim().slice(0,40):null;
 const email=typeof body.email==="string"?body.email.trim().slice(0,254):null;
 if(!fullName)return NextResponse.json({error:"Nom du client requis."},{status:400});
 const customer=await prisma.$transaction(async tx=>{
  const created=await tx.customer.create({data:{fullName,phone:phone||null,email:email||null}});
  await tx.auditLog.create({data:{actorId:access.userId,action:"CUSTOMER_CREATED",entity:"Customer",entityId:created.id,details:{fullName,phone}}});
  return created;
 });
 return NextResponse.json(customer,{status:201});
}
