import test from 'node:test';
import assert from 'node:assert/strict';
import {formatIberfitDate} from '../src/m26/domain/civil-date.js';

const locales=['es-ES','es-CL','en-US','fr-FR','pt-PT'];
const zones=['America/Santiago','Europe/Madrid','UTC'];
const styles=['short','medium','long','full'];
const modes=[true,false,'auto'];

const instants=[
  '2026-01-01T00:00:00Z',
  '2026-04-04T23:59:00Z',
  '2026-04-05T03:00:00Z',
  '2026-09-06T04:00:00Z',
  '2026-12-31T23:59:00Z',
  '2028-02-29T12:00:00Z'
];

test('Instant formatting preserves native Intl across cache rotation',()=>{
  for(let round=0;round<2;round++){
    for(const locale of locales){
      for(const timeZone of zones){
        for(const dateStyle of styles){
          for(const includeTime of modes){
            const options={dateStyle,timeZone};
            if(includeTime!==false)options.timeStyle='short';

            const reference=new Intl.DateTimeFormat(locale,options);

            for(const value of instants){
              assert.equal(
                formatIberfitDate(value,{
                  locale,timeZone,dateStyle,includeTime
                }),
                reference.format(new Date(value))
              );
            }
          }
        }
      }
    }
  }
});

test('Civil dates preserve the original IBERFIT formatting contract',()=>{
  const dates=[
    '2026-01-01',
    '2026-04-05',
    '2026-12-31',
    '2028-02-29'
  ];

  for(const locale of locales){
    for(const dateStyle of styles){
      const options=dateStyle==='medium'
        ?{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}
        :{dateStyle,timeZone:'UTC'};

      const reference=new Intl.DateTimeFormat(locale,options);

      for(const value of dates){
        const expected=reference.format(
          new Date(value+'T00:00:00Z')
        );

        for(const timeZone of zones){
          for(const includeTime of modes){
            assert.equal(
              formatIberfitDate(value,{
                locale,timeZone,dateStyle,includeTime
              }),
              expected
            );
          }
        }
      }
    }
  }
});

test('Invalid dates remain null after cache population',()=>{
  for(const locale of locales){
    for(const timeZone of zones){
      for(const dateStyle of styles){
        const config={locale,timeZone,dateStyle};

        formatIberfitDate('2028-02-29',config);

        for(const value of [
          null,undefined,'','invalid',
          '2026-02-30','2026-13-01',
          new Date(NaN)
        ]){
          assert.equal(
            formatIberfitDate(value,config),
            null
          );
        }
      }
    }
  }
});