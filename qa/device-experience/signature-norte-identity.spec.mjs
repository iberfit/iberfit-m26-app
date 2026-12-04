import {test,expect} from '@playwright/test';

test('SIGNATURE Norte · original assets at real sizes without horizontal overflow',async({page})=>{
  const external=[],errors=[];
  page.on('request',r=>{if(!r.url().startsWith('http://127.0.0.1:4216/'))external.push(r.url());});
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto('/qa/visual/signature-norte-identity.fixture.html');
  await expect(page.locator('h1')).toHaveText('Identidad Norte');
  const images=page.locator('main img');
  await expect(images).toHaveCount(13);
  await expect.poll(()=>images.evaluateAll(imgs=>imgs.every(i=>i.complete&&i.naturalWidth>0))).toBe(true);
  const geometry=await page.evaluate(()=>({
    overflow:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth,
    marks:[...document.querySelectorAll('.context img')].map(i=>({
      width:i.getBoundingClientRect().width,height:i.getBoundingClientRect().height,
      filter:getComputedStyle(i).filter,fit:getComputedStyle(i).objectFit,
    })),
    signatures:[...document.querySelectorAll('.signature')].map(i=>{
      const rect=i.getBoundingClientRect();
      return {ratio:rect.width/rect.height,width:rect.width,parent:i.parentElement.clientWidth};
    }),
  }));
  expect(geometry.overflow).toBeLessThanOrEqual(1);
  for(const mark of geometry.marks)expect(mark).toEqual({width:34,height:38,filter:'none',fit:'contain'});
  for(const signature of geometry.signatures){
    expect(signature.ratio).toBeCloseTo(660/140,1);
    expect(signature.width).toBeLessThanOrEqual(signature.parent);
  }
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
  await page.emulateMedia({forcedColors:'active'});
  await expect(page.getByRole('heading',{name:'Fondo oscuro'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Fondo claro'})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
});
