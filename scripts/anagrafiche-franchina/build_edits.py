import json,sys
d=json.load(open('out/proposte.json'))
edits=[]
for p in d['proposte']:
    v=p["value"]
    if p["cella"][0] in "JK" and not v.startswith("'"): v="'"+v
    edits.append({"kind":"writeCells","sheet":p["foglio"],"topLeft":p["cella"],"rows":[[v]]})
for s in d['stati']:
    edits.append({"kind":"writeCells","sheet":s['foglio'],"topLeft":s['cella'],"rows":[[s['value']]]})
fmt=[]
for sh in ("Cli","For"):
    r=[p['cella'] for p in d['proposte'] if p['foglio']==sh]
    if r: fmt.append({"kind":"formatCells","sheet":sh,"ranges":r,"format":{"fillColor":{"kind":"rgb","hex":"#ffff00"}}})
chunks=[edits[i:i+60] for i in range(0,len(edits),60)]
chunks[-1]+=fmt if len(chunks[-1])+len(fmt)<=64 else []
if len(chunks[-1])>64 or fmt[0] not in chunks[-1]: chunks.append(fmt)
for i,c in enumerate(chunks): json.dump(c,open(f'out/edits_{i}.json','w'),ensure_ascii=False)
print(len(edits),'edits in',len(chunks),'chunks',[len(c) for c in chunks])
