import { NextResponse } from "next/server";
import { Prisma, PurchaseStatus } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import { requireRole, type AppRole } from "@/lib/require-role";

const staff: AppRole[] = ["OWNER","ADMIN","PHARMACIST","CASHIER","STOCK_MANAGER","ACCOUNTANT"];
const managers: AppRole[] = ["OWNER","ADMIN","PHARMACIST","STOCK_MANAGER"];
type ItemInput={productId?:unknown;quantity?:unknown;unitCost?:unknown;batchNumber?:unknown;expiryDate?:unknown};

export async function GET() {
  const access=await requireRole(staff);
  if(!access.ok)return NextResponse.json({error:access.message},{status:access.status});
  const purchases=await prisma.purchase.findMany({
    take:100,orderBy:{createdAt:"desc"},
    include:{supplier:{select:{name:true}},purchaser:{select:{fullName:true}},items:{include:{product:{select:{name:true,sku:true}}}}},
  });
  return NextResponse.json(purchases);
}

export async function POST(request:Request) {
  const access=await requireRole(managers);
  if(!access.ok)return NextResponse.json({error:access.message},{status:access.status});
  let body:Record<string,unknown>;
  try{body=await request.json();}catch{return NextResponse.json({error:"JSON invalide."},{status:400});}
  const supplierId=typeof body.supplierId==="string"?body.supplierId:"";
  if(!supplierId||!Array.isArray(body.items)||body.items.length<1||body.items.length>100){
    return NextResponse.json({error:"Fournisseur et lignes d’achat requis."},{status:400});
  }
  const items=body.items as ItemInput[];
  for(const item of items){
    if(typeof item.productId!=="string"||typeof item.quantity!=="number"||!Number.isFinite(item.quantity)||item.quantity<=0||item.quantity>100000||Math.abs(item.quantity*1000-Math.round(item.quantity*1000))>0.000001||
       typeof item.unitCost!=="number"||!Number.isFinite(item.unitCost)||item.unitCost<0||
       typeof item.batchNumber!=="string"||!item.batchNumber.trim()){
      return NextResponse.json({error:"Produit, quantité, coût et numéro de lot valides sont requis."},{status:400});
    }
    if(item.expiryDate){const date=new Date(String(item.expiryDate));if(Number.isNaN(date.getTime()))return NextResponse.json({error:"Date de péremption invalide."},{status:400});}
  }
  try{
    const purchase=await prisma.$transaction(async tx=>{
      const supplier=await tx.supplier.findUnique({where:{id:supplierId}});
      if(!supplier)throw new Error("SUPPLIER_NOT_FOUND");
      const settings=await tx.appSettings.findUnique({where:{id:"main"}});
      if(!settings)throw new Error("APP_SETTINGS_MISSING");
      const currencyDigits=settings.currencyDigits;
      const currencyFactor=10**currencyDigits;
      if (items.some(item => Math.abs((item.unitCost as number) * currencyFactor - Math.round((item.unitCost as number) * currencyFactor)) > 0.000001)) {
        throw new Error("PURCHASE_COST_PRECISION");
      }
      const lineData=items.map(item=>({
        productId:item.productId as string,quantity:item.quantity as number,unitCost:item.unitCost as number,
        batchNumber:(item.batchNumber as string).trim().slice(0,80),
        expiryDate:item.expiryDate?new Date(String(item.expiryDate)):null,
      }));
      const products=await tx.product.findMany({where:{id:{in:lineData.map(i=>i.productId)},status:"ACTIVE"},select:{id:true}});
      if(products.length!==new Set(lineData.map(i=>i.productId)).size)throw new Error("PRODUCT_NOT_FOUND");
      const subtotalUnits=lineData.reduce((sum,item)=>sum+Math.round(item.unitCost*currencyFactor*item.quantity),0);
      const created=await tx.purchase.create({
        data:{
          receiptNumber:`ACH-${new Date().toISOString().replace(/[-:.TZ]/g,"").slice(0,14)}-${randomUUID().slice(0,8).toUpperCase()}`,
          supplierId,purchaserId:access.userId,status:PurchaseStatus.RECEIVED,
          subtotal:new Prisma.Decimal((subtotalUnits/currencyFactor).toFixed(currencyDigits)),currencyCode:settings.currencyCode,
        },
      });
      for(const item of lineData){
        const existing=await tx.productBatch.findUnique({where:{productId_batchNumber:{productId:item.productId,batchNumber:item.batchNumber}}});
        if(existing&&existing.expiryDate&&item.expiryDate&&existing.expiryDate.getTime()!==item.expiryDate.getTime())throw new Error("BATCH_EXPIRY_MISMATCH");
        let batchId:string;
        if(existing){
          const oldQty=existing.quantity.toNumber();
          const newQty=oldQty+item.quantity;
          const weightedCost=newQty>0?(oldQty*existing.purchaseCost.toNumber()+item.quantity*item.unitCost)/newQty:item.unitCost;
          const batch=await tx.productBatch.update({where:{id:existing.id},data:{quantity:{increment:new Prisma.Decimal(item.quantity)},purchaseCost:new Prisma.Decimal(weightedCost.toFixed(2)),expiryDate:existing.expiryDate??item.expiryDate}});
          batchId=batch.id;
        }else{
          const batch=await tx.productBatch.create({data:{productId:item.productId,batchNumber:item.batchNumber,expiryDate:item.expiryDate,quantity:new Prisma.Decimal(item.quantity),purchaseCost:new Prisma.Decimal(item.unitCost)}});
          batchId=batch.id;
        }
        await tx.product.update({where:{id:item.productId},data:{purchasePrice:new Prisma.Decimal(item.unitCost)}});
        await tx.purchaseItem.create({data:{purchaseId:created.id,productId:item.productId,batchId,batchNumber:item.batchNumber,expiryDate:item.expiryDate,quantity:new Prisma.Decimal(item.quantity),unitCost:new Prisma.Decimal(item.unitCost),lineTotal:new Prisma.Decimal((Math.round(item.unitCost*currencyFactor*item.quantity)/currencyFactor).toFixed(currencyDigits))}});
      }
      await tx.auditLog.create({data:{actorId:access.userId,action:"PURCHASE_RECEIVED",entity:"Purchase",entityId:created.id,details:{receiptNumber:created.receiptNumber,supplierId,itemCount:lineData.length,total:created.subtotal.toString(),currencyCode:created.currencyCode}}});
      return tx.purchase.findUniqueOrThrow({where:{id:created.id},include:{supplier:{select:{name:true}},items:{include:{product:{select:{name:true,sku:true}}}}}});
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,maxWait:5000,timeout:15000});
    return NextResponse.json(purchase,{status:201});
  }catch(error){
    const code=error instanceof Error?error.message:"";
    const errors:Record<string,[number,string]>={SUPPLIER_NOT_FOUND:[404,"Fournisseur introuvable."],PRODUCT_NOT_FOUND:[404,"Produit actif introuvable."],APP_SETTINGS_MISSING:[503,"Paramètres de monnaie indisponibles."],PURCHASE_COST_PRECISION:[400,"Les coûts d’achat doivent respecter la précision de la monnaie configurée."],BATCH_EXPIRY_MISMATCH:[409,"La date de péremption ne correspond pas au lot déjà enregistré."]};
    if(errors[code])return NextResponse.json({error:errors[code][1]},{status:errors[code][0]});
    if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==="P2034")return NextResponse.json({error:"Conflit simultané de stock. Réessayez."},{status:409});
    throw error;
  }
}
