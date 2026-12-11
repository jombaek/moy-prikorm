import {mkdir, readFile, writeFile} from 'node:fs/promises';

const site=new URL('./public/',import.meta.url);
await mkdir(site,{recursive:true});
for(const name of ['index.html','diary-schema.js','family-client.js','catalog.js','catalog.css']) {
  let source=await readFile(new URL('../../'+name,import.meta.url),'utf8');
  if(name==='index.html') source=source.replace('<title>Мой прикорм</title>','<title>Мой прикорм · ТЕСТ</title>')
    .replace('<main><header>','<main><p class="notice">Тестовый дневник · используйте вымышленные записи</p><header>');
  await writeFile(new URL(name,site),source);
}
await writeFile(new URL('family-config.js',site),"window.FAMILY_API=location.origin+'/api';\n");
