// IBERFIT Private Coach: assisted draft composition, never a server command.
// Requests use the already authorized Client–Coach message thread. No upload,
// calendar permission, diagnosis, automatic booking or priority SLA is implied.
export const CLIENT_SERVICE_PROMPTS=Object.freeze([
  Object.freeze({
    key:'agenda',label:'Ajustar agenda',
    draft:'Quisiera revisar la fecha, la hora o el lugar de una próxima sesión. Mi disponibilidad alternativa es: [indica opciones]. Prefiero: [presencial, domicilio, oficina u online]. ¿Podemos confirmarlo juntos?',
  }),
  Object.freeze({
    key:'adaptar',label:'Adaptar mi sesión',
    draft:'Hoy necesito adaptar mi entrenamiento. Sesión o fecha: [indica cuál]. Tiempo disponible: [minutos]. Material y espacio: [indica qué tienes o si no lo sabes]. ¿Puedes proponerme una opción compatible con mi objetivo y confirmar cualquier cambio? Mantendré la planificación publicada hasta que acordemos el ajuste.',
  }),
  Object.freeze({
    key:'viaje',label:'Viaje y entrenamiento',
    draft:'Voy a viajar y quiero mantener la continuidad del ciclo sin cambiar el plan por mi cuenta. Fechas: [inicio y fin]. Destino y huso horario: [si quieres compartirlos]. Días y tiempo disponible: [indica]. Material y espacio: [si los conoces]. ¿Puedes revisar qué sesiones y variantes son adecuadas y confirmarme los cambios?',
  }),
  Object.freeze({
    key:'tecnica',label:'Consultar técnica',
    draft:'Tengo una consulta sobre la ejecución de un ejercicio: [nombre]. Lo que me genera dudas es: [descripción]. ¿Puedes explicarme qué puntos técnicos debo comprobar? Por ahora prefiero resolverlo sin envío de vídeo.',
  }),
  Object.freeze({
    key:'habitos',label:'Comidas y hábitos',
    draft:'Esta semana tendré comidas fuera de casa o cambios de rutina. Me gustaría recibir orientaciones generales y prácticas compatibles con mi entrenamiento, sin una dieta restrictiva. Contexto: [si quieres, añade detalles].',
  }),
  Object.freeze({
    key:'informe',label:'Revisar mi informe',
    draft:'Me gustaría comentar contigo mi informe de seguimiento. Periodo o informe: [indica cuál]. Lo que quiero comprender mejor: [indica tu duda]. ¿Podemos revisar los resultados y acordar el siguiente paso?',
  }),
  Object.freeze({
    key:'hotel',group:'executive',label:'Gimnasio de hotel',
    draft:'Estaré en un hotel o apartamento. Material confirmado: [mancuernas, bandas, máquinas, ninguno o no lo sé]. Espacio disponible: [habitación o gimnasio]. Duración máxima por sesión: [minutos]. ¿Puedes proponerme alternativas compatibles con el objetivo de mi ciclo? Prefiero que no se cambie la sesión publicada hasta que tú lo confirmes.',
  }),
  Object.freeze({
    key:'jetlag',group:'executive',label:'Cambio de horario',
    draft:'Voy a cambiar de huso horario y me gustaría organizar el entrenamiento sin descuidar el descanso. Destino y fechas: [opcional]. Diferencia horaria: [si la conoces]. Sueño y energía percibidos: [si quieres]. ¿Podemos revisar el mejor momento para entrenar y unas pautas generales de descanso? No necesito recomendaciones médicas.',
  }),
  Object.freeze({
    key:'retomar',group:'executive',label:'Retomar mi entrenamiento',
    draft:'Quiero retomar mi entrenamiento después de una pausa. Última sesión o tiempo sin entrenar: [si lo recuerdas]. Disponibilidad, material y cambios de rutina: [indica lo que quieras compartir]. ¿Podemos revisar juntos cómo reincorporarme de forma progresiva y acordar una primera sesión? Prefiero que confirmes cualquier cambio antes de modificar el plan publicado.',
  }),
  Object.freeze({
    key:'recuperacion',group:'executive',label:'Recuperación y carga',
    draft:'Antes de nuestra próxima sesión quiero comentar cómo he recuperado. Sueño, fatiga y energía: [opcional]. Molestias o limitaciones: [opcional]. ¿Podemos revisar juntos si conviene ajustar el trabajo? Prefiero que la prescripción la decidas tú al valorar mi situación.',
  }),
]);
const BY_KEY=Object.freeze(Object.fromEntries(CLIENT_SERVICE_PROMPTS.map(x=>[x.key,x])));
const ADAPT_REQUEST_TRANSLATIONS=Object.freeze({
  en:Object.freeze({label:'Adapt my workout',draft:'I need to adapt my workout today. Workout or date: [specify]. Available time: [minutes]. Equipment and space: [describe what you have or say if you are unsure]. Could you suggest an option that fits my goal and confirm any changes? I will keep the published plan until we agree on the adjustment.'}),
  fr:Object.freeze({label:'Adapter ma séance',draft:'Je dois adapter mon entraînement aujourd’hui. Séance ou date : [précisez]. Temps disponible : [minutes]. Matériel et espace : [précisez ce dont vous disposez ou indiquez si vous ne savez pas]. Pouvez-vous proposer une option adaptée à mon objectif et confirmer tout changement ? Je conserverai le programme publié jusqu’à ce que nous convenions de l’ajustement.'}),
  pt:Object.freeze({label:'Adaptar a minha sessão',draft:'Hoje preciso de adaptar o meu treino. Sessão ou data: [indica qual]. Tempo disponível: [minutos]. Material e espaço: [indica o que tens ou se não sabes]. Podes propor uma opção adequada ao meu objetivo e confirmar qualquer alteração? Manterei o plano publicado até acordarmos o ajuste.'}),
});
const RETURN_REQUEST_TRANSLATIONS=Object.freeze({
  en:Object.freeze({label:'Return to training',draft:'I would like to return to training after a break. Last session or time away: [if you remember]. Availability, equipment and changes to my routine: [share what you wish]. Could we review a gradual return together and agree on a first session? Please confirm any changes before the published plan is modified.'}),
  fr:Object.freeze({label:'Reprendre mon entraînement',draft:'Je souhaite reprendre mon entraînement après une pause. Dernière séance ou durée de la pause : [si vous vous en souvenez]. Disponibilités, matériel et changements de routine : [partagez ce que vous souhaitez]. Pouvons-nous préparer ensemble une reprise progressive et convenir d’une première séance ? Merci de confirmer tout changement avant de modifier le programme publié.'}),
  pt:Object.freeze({label:'Retomar o meu treino',draft:'Quero retomar o meu treino depois de uma pausa. Última sessão ou tempo sem treinar: [se te lembrares]. Disponibilidade, material e mudanças na rotina: [partilha o que quiseres]. Podemos preparar juntos um regresso gradual e acordar uma primeira sessão? Prefiro que confirmes qualquer alteração antes de modificar o plano publicado.'}),
});
const EXISTING_REQUEST_TRANSLATIONS=Object.freeze({
  agenda:Object.freeze({
    en:Object.freeze({label:"Adjust my schedule",draft:"I would like to review the date, time or location of an upcoming session. My alternative availability is: [list options]. I prefer: [in person, at home, at the office or online]. Could we confirm it together?"}),
    fr:Object.freeze({label:"Adapter mon agenda",draft:"Je souhaite revoir la date, l’heure ou le lieu d’une prochaine séance. Mes autres disponibilités : [indiquez les options]. Je préfère : [en présentiel, à domicile, au bureau ou en ligne]. Pouvons-nous le confirmer ensemble ?"}),
    pt:Object.freeze({label:"Ajustar a minha agenda",draft:"Gostaria de rever a data, a hora ou o local de uma próxima sessão. A minha disponibilidade alternativa é: [indica opções]. Prefiro: [presencial, em casa, no escritório ou online]. Podemos confirmar em conjunto?"}),
  }),
  viaje:Object.freeze({
    en:Object.freeze({label:"Travel and training",draft:"I will be travelling and want to maintain continuity without changing the plan on my own. Dates: [start and end]. Destination and time zone: [optional]. Available days and time: [specify]. Equipment and space: [if known]. Could you review suitable sessions and alternatives and confirm any changes?"}),
    fr:Object.freeze({label:"Voyage et entraînement",draft:"Je vais voyager et souhaite poursuivre mon programme sans le modifier seul. Dates : [début et fin]. Destination et fuseau horaire : [facultatif]. Jours et temps disponibles : [précisez]. Matériel et espace : [si connus]. Pouvez-vous vérifier les séances et variantes adaptées et confirmer les changements ?"}),
    pt:Object.freeze({label:"Viagem e treino",draft:"Vou viajar e quero manter a continuidade do ciclo sem alterar o plano por minha conta. Datas: [início e fim]. Destino e fuso horário: [opcional]. Dias e tempo disponíveis: [indica]. Material e espaço: [se souberes]. Podes rever as sessões e variantes adequadas e confirmar as alterações?"}),
  }),
  tecnica:Object.freeze({
    en:Object.freeze({label:"Ask about technique",draft:"I have a question about how to perform an exercise: [name]. What I am unsure about: [description]. Could you explain which technical points to check? For now I would prefer to discuss this without sending a video."}),
    fr:Object.freeze({label:"Question sur la technique",draft:"J’ai une question sur l’exécution d’un exercice : [nom]. Ce qui me pose question : [description]. Pouvez-vous expliquer les points techniques à vérifier ? Pour le moment, je préfère en discuter sans envoyer de vidéo."}),
    pt:Object.freeze({label:"Consultar a técnica",draft:"Tenho uma dúvida sobre a execução de um exercício: [nome]. O que me suscita dúvidas: [descrição]. Podes explicar os aspetos técnicos que devo verificar? Por agora, prefiro esclarecer sem enviar vídeo."}),
  }),
  habitos:Object.freeze({
    en:Object.freeze({label:"Meals and habits",draft:"This week I will be eating away from home or changing my routine. I would appreciate practical, general guidance compatible with my training, without a restrictive diet. Context: [add details if you wish]."}),
    fr:Object.freeze({label:"Repas et habitudes",draft:"Cette semaine, je prendrai des repas à l’extérieur ou modifierai mes habitudes. J’aimerais des conseils généraux et pratiques compatibles avec mon entraînement, sans régime restrictif. Contexte : [ajoutez des détails si vous le souhaitez]."}),
    pt:Object.freeze({label:"Refeições e hábitos",draft:"Esta semana vou fazer refeições fora de casa ou mudar a rotina. Gostaria de receber orientações gerais e práticas compatíveis com o meu treino, sem uma dieta restritiva. Contexto: [acrescenta detalhes se quiseres]."}),
  }),
  informe:Object.freeze({
    en:Object.freeze({label:"Review my report",draft:"I would like to discuss my follow-up report with you. Period or report: [specify]. What I want to understand better: [describe your question]. Could we review the results and agree on the next step?"}),
    fr:Object.freeze({label:"Revoir mon rapport",draft:"J’aimerais discuter de mon rapport de suivi avec vous. Période ou rapport : [précisez]. Ce que je souhaite mieux comprendre : [indiquez votre question]. Pouvons-nous examiner les résultats et convenir de la prochaine étape ?"}),
    pt:Object.freeze({label:"Rever o meu relatório",draft:"Gostaria de comentar contigo o meu relatório de acompanhamento. Período ou relatório: [indica qual]. O que quero compreender melhor: [indica a dúvida]. Podemos rever os resultados e acordar o próximo passo?"}),
  }),
  hotel:Object.freeze({
    en:Object.freeze({label:"Hotel gym",draft:"I will be staying in a hotel or apartment. Confirmed equipment: [dumbbells, bands, machines, none or unknown]. Available space: [room or gym]. Maximum time per session: [minutes]. Could you suggest options that fit my training goal? Please confirm any changes before the published session is modified."}),
    fr:Object.freeze({label:"Salle de sport de l’hôtel",draft:"Je séjournerai dans un hôtel ou un appartement. Matériel confirmé : [haltères, élastiques, machines, aucun ou inconnu]. Espace disponible : [chambre ou salle de sport]. Durée maximale par séance : [minutes]. Pouvez-vous proposer des variantes adaptées à mon objectif ? Merci de confirmer toute modification avant de changer la séance publiée."}),
    pt:Object.freeze({label:"Ginásio do hotel",draft:"Vou ficar num hotel ou apartamento. Material confirmado: [halteres, elásticos, máquinas, nenhum ou não sei]. Espaço disponível: [quarto ou ginásio]. Duração máxima por sessão: [minutos]. Podes sugerir alternativas adequadas ao meu objetivo? Prefiro que confirmes qualquer alteração antes de modificar a sessão publicada."}),
  }),
  jetlag:Object.freeze({
    en:Object.freeze({label:"Time zone change",draft:"I will be changing time zones and would like to organise training without neglecting rest. Destination and dates: [optional]. Time difference: [if known]. Perceived sleep and energy: [optional]. Could we discuss suitable training times and general rest guidance? I do not need medical recommendations."}),
    fr:Object.freeze({label:"Changement de fuseau horaire",draft:"Je vais changer de fuseau horaire et souhaite organiser mon entraînement sans négliger le repos. Destination et dates : [facultatif]. Décalage horaire : [si connu]. Sommeil et énergie ressentis : [facultatif]. Pouvons-nous discuter des horaires d’entraînement et de conseils généraux de repos ? Je n’ai pas besoin de recommandations médicales."}),
    pt:Object.freeze({label:"Mudança de fuso horário",draft:"Vou mudar de fuso horário e gostaria de organizar o treino sem descuidar o descanso. Destino e datas: [opcional]. Diferença horária: [se souberes]. Sono e energia percebidos: [opcional]. Podemos rever os horários de treino e orientações gerais de descanso? Não preciso de recomendações médicas."}),
  }),
  recuperacion:Object.freeze({
    en:Object.freeze({label:"Recovery and workload",draft:"Before our next session I would like to discuss my recovery. Sleep, fatigue and energy: [optional]. Discomfort or limitations: [optional]. Could we review whether the training needs adjusting? I would prefer you to decide the prescription after assessing my situation."}),
    fr:Object.freeze({label:"Récupération et charge",draft:"Avant notre prochaine séance, je souhaite parler de ma récupération. Sommeil, fatigue et énergie : [facultatif]. Gênes ou limitations : [facultatif]. Pouvons-nous examiner ensemble si le travail doit être adapté ? Je préfère que vous décidiez de la prescription après avoir évalué ma situation."}),
    pt:Object.freeze({label:"Recuperação e carga",draft:"Antes da próxima sessão quero comentar como recuperei. Sono, fadiga e energia: [opcional]. Desconforto ou limitações: [opcional]. Podemos rever juntos se convém ajustar o treino? Prefiro que decidas a prescrição depois de avaliar a minha situação."}),
  }),
});
export function clientServicePrompt(key,{language='es'}={}){
  if(typeof key!=='string'||!Object.hasOwn(BY_KEY,key))return null;
  const item=BY_KEY[key];
  const translations=key==='adaptar'?ADAPT_REQUEST_TRANSLATIONS:key==='retomar'?RETURN_REQUEST_TRANSLATIONS:EXISTING_REQUEST_TRANSLATIONS[key];
  const translated=translations&&Object.hasOwn(translations,language)?translations[language]:null;
  return translated?Object.freeze({...item,...translated}):item;
}

// Keep the existing composer editable; repeated taps must not duplicate a draft.
export function appendCommunicationPrompt(current,prompt){
  const text=String(current??'');
  if(typeof prompt!=='string'||!prompt.trim()||text.includes(prompt))return text;
  return text.trim()?text.trimEnd()+'\n\n'+prompt:prompt;
}
