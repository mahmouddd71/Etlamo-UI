// Preferences only: directory entries do not assert availability, a partnership or a booking price.
const pair=(en,ar)=>({en,ar});
export const extraKinds=['catering','music','dancer','photography','decor'];
export const extraNames={catering:pair('Catering','كاترينج خاص'),music:pair('Singer / music','مغني / موسيقى'),dancer:pair('Oriental dancer','رقص شرقي'),photography:pair('Photography','تصوير'),decor:pair('Decor upgrade','ديكور إضافي')};
export const extraStyles={
  catering:[['buffet','Buffet','بوفيه'],['plated','Plated menu','وجبات مقدمة'],['egyptian','Egyptian menu','أكل مصري'],['international','International menu','أكل عالمي'],['desserts','Desserts','حلويات']],
  music:[['pop','Pop','بوب'],['shaabi','Shaabi','شعبي'],['band','Live band','فرقة لايف'],['dj','DJ','دي جي']],
  dancer:[['oriental','Oriental show','عرض شرقي']],
  photography:[['photo','Photography','فوتوغرافيا'],['video','Video','فيديو'],['both','Photo + video','فوتوغرافيا وفيديو']],
  decor:[['flowers','Fresh flowers','ورد طبيعي'],['stage','Stage upgrade','تجهيز مسرح'],['lighting','Special lighting','إضاءة خاصة'],['full','Full decor upgrade','ديكور فاخر كامل']],
};
export const preferenceDirectory=[
  {id:'amr-diab',kind:'music',name:pair('Amr Diab','عمرو دياب'),source:'https://amrdiab.net/'},
  {id:'tamer-hosny',kind:'music',name:pair('Tamer Hosny','تامر حسني'),source:'https://www.youtube.com/channel/UC0PClesNONq7W_h1Mvj1z2g'},
  {id:'hamaki',kind:'music',name:pair('Mohamed Hamaki','محمد حماقي'),source:'https://hamaki.me/'},
  {id:'dina',kind:'dancer',name:pair('Dina','دينا'),source:'https://elcinema.com/en/person/1063300/'},
  {id:'randa-kamel',kind:'dancer',name:pair('Randa Kamel','رندا كمال'),source:'https://randakamelmusic.com/'},
  {id:'safinaz',kind:'dancer',name:pair('Safinaz','صافيناز'),source:'https://elcinema.com/en/person/2068236/'},
  {id:'catering-co',kind:'catering',name:pair('The Catering Co. Kitchen','ذا كاترينج كو كيتشن'),source:'https://www.thecateringcokitchen.com/'},
  {id:'crown',kind:'catering',name:pair('Crown Catering','كراون كاترينج'),source:'https://crownforcatering.com/'},
  {id:'lozan',kind:'catering',name:pair('LOZAN Catering','لوزان كاترينج'),source:'https://www.lozan.catering/'},
  {id:'nawara',kind:'catering',name:pair('Ghada Nawara Catering','غادة نوارة كاترينج'),source:'https://nawara.world/'},
  {id:'abela',kind:'catering',name:pair('Abela Egypt','أبيلا مصر'),source:'https://www.abelaegypt.com/'},
];
export const orderStatuses={DRAFT:pair('Draft','مسودة'),PENDING:pair('Admin review','بانتظار مراجعة الإدارة'),OFFERED:pair('Final quote ready','العرض النهائي جاهز'),PAYMENT_PENDING:pair('Awaiting payment','بانتظار الدفع'),PAYMENT_REVIEW:pair('Payment verification','التحقق من الدفع'),CONFIRMED:pair('Confirmed','مؤكد'),PREPARING:pair('In preparation','جاري التجهيز'),COMPLETED:pair('Completed','تم التنفيذ'),DECLINED:pair('Declined','مرفوض'),CANCELLED:pair('Cancelled','ملغي')};
export const essentialPrice=(pkg,guests)=>({amount:pkg.price+(Number.isSafeInteger(pkg.perGuest)?pkg.perGuest*guests:0),pricedForGuests:Number.isSafeInteger(pkg.perGuest)});
export const quoteKeys=extras=>['essential',...extras.map(x=>x.kind),'service','tax'];
