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

/* Compact guide geometry against the shipped styles; no fake auth or server mutation. */
test('SIGNATURE compact guide keeps every command visible with long translated copy',async({page})=>{
  await page.goto('/qa/visual/signature-norte-identity.fixture.html');
  await page.addStyleTag({url:'/src/m26/design/runtime-static.css'});
  await page.addStyleTag({url:'/src/m26/design/guided-tour-responsive.css'});
  for(const width of [320,390]){
    await page.setViewportSize({width,height:568});
    for(const kind of ['context-guide','guided-welcome']){
      await page.evaluate(kind=>{
        document.querySelector('[data-guide-geometry-fixture]')?.remove();
        const guide=document.createElement('aside');
        guide.className='m26-client-'+kind;
        guide.setAttribute('data-guide-geometry-fixture','');
        guide.innerHTML='<div class="'+guide.className+'-head"><div><p class="m26-eyebrow">Guía IBERFIT</p><h2>Tu evolución y tus próximos pasos</h2></div><button type="button" aria-label="Cerrar">×</button></div><p class="'+guide.className+'-copy">'+('Consulta los registros de tu entrenamiento y la información disponible. ').repeat(14)+'</p><div class="'+guide.className+'-actions"><button type="button">Ahora no</button><button type="button">Continuar</button></div>';
        document.body.append(guide);
      },kind);
      const guide=page.locator('[data-guide-geometry-fixture]');
      const geometry=await guide.evaluate((el,kind)=>{
        const rect=el.getBoundingClientRect();
        const body=el.querySelector('.m26-client-'+kind+'-copy');
        const buttons=[...el.querySelectorAll('button')].map(b=>{
          const r=b.getBoundingClientRect();
          return {inside:r.top>=rect.top-1&&r.bottom<=rect.bottom+1&&r.left>=rect.left-1&&r.right<=rect.right+1,height:r.height,width:r.width};
        });
        return {bottom:innerHeight-rect.bottom,bodyScrollable:body.scrollHeight>body.clientHeight,bodyHeight:body.clientHeight,buttons};
      },kind);
      expect(geometry.bottom).toBeGreaterThanOrEqual(96);
      expect(geometry.bodyScrollable).toBe(true);
      expect(geometry.bodyHeight).toBeGreaterThan(0);
      for(const button of geometry.buttons){
        expect(button.inside).toBe(true);
        expect(button.height).toBeGreaterThanOrEqual(44);
        expect(button.width).toBeGreaterThanOrEqual(44);
      }
      await guide.getByRole('button',{name:'Continuar'}).click();
    }
  }
});
