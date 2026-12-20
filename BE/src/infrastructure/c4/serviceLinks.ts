import ts from "typescript";
import type { Mod, SourceIndex } from "./sourceSignals.js";
import type { ContainerDetection, SourceRef, RelationshipEvidence } from "../../domain/c4/types.js";
import type { AssembleResult } from "../../domain/c4/assemble.js";

type Site = { owner: string; ref: SourceRef; callerRoute?:RelationshipEvidence['callerRoute'] };
type Call = Site & { op: "gRPC" | "send" | "emit"; key: string };
type Contract = { name: string; ref: SourceRef };
const lower = (s: string) => s[0].toLowerCase()+s.slice(1);
function add<T>(map: Map<string,T[]>, k: string, v: T) {
  const list = map.get(k);
  if (list) list.push(v);
  else map.set(k,[v]);
}
function visit(n: ts.Node, fn: (n: ts.Node)=>void) {
  fn(n);
  n.forEachChild(child => { if (!ts.isClassLike(child)) visit(child,fn); });
}
function contracts(files: Map<string,string>) {
  const result = new Map<string,Contract[]>();
  for (const [file,source] of files) {
    const text = source.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"/g,s=>s.replace(/[^\n]/g," "));
    const pkg = text.match(/\bpackage\s+([\w.]+)\s*;/)?.[1];
    for (const service of text.matchAll(/\bservice\s+(\w+)\s*\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g)) {
      const lines = text.slice(0,service.index).split("\n").length;
      for (const method of service[0].matchAll(/\brpc\s+(\w+)\s*\(\s*(?!stream\b)[.\w]+\s*\)\s*returns\s*\(\s*(?!stream\b)[.\w]+\s*\)/g)) {
        add(result,service[1]+"."+lower(method[1]),{
          name:[pkg,service[1],method[1]].filter(Boolean).join("."),
          ref:{file,line:lines+service[0].slice(0,method.index).split("\n").length-1},
        });
      }
    }
  }
  return result;
}

// Follow named bindings and re-exports only. Never guess a constant from an unrelated module.
function constant(index:SourceIndex, mod:Mod, key:string, seen=new Set<string>()): string | undefined {
  const id=mod.file+"#"+key;
  if (seen.size>=48 || seen.has(id)) return;
  seen.add(id);
  const value=mod.decls.get(key);
  if(value && ts.isStringLiteralLike(value) && ts.isVariableDeclaration(value.parent)
    && (value.parent.parent.flags & ts.NodeFlags.Const)) return value.text;
  const binding=mod.bindings.get(key);
  const source=binding?.resolved && index.mods.get(binding.resolved);
  if(source && binding) return constant(index,source,binding.imported,seen);
  const values=new Set<string>();
  for(const st of mod.sf.statements){
    if(!ts.isExportDeclaration(st)||!st.moduleSpecifier||!ts.isStringLiteral(st.moduleSpecifier)) continue;
    const el=st.exportClause;
    const orig=el && ts.isNamedExports(el)?el.elements.find(v=>v.name.text===key):undefined;
    if(el&&!orig) continue;
    const path=index.resolve(mod.file,st.moduleSpecifier.text);
    const other=path && index.mods.get(path);
    const found=other && constant(index,other,orig?.propertyName?.text??key,seen);
    if(found)values.add(found);
  }
  if(values.size===1)return [...values][0];
}

export function appendServiceLinks(index:SourceIndex, detection:ContainerDetection, protos:Map<string,string>, result:AssembleResult,routes: {method:string;file:string;line:number;path:string;handler?:string}[]=[]) {
  const handlers=new Map<string,Site[]>(),calls:Call[]=[];
  let skipped=0;
  for(const [file,mod] of index.mods){
    const ownership=detection.owners.get(file);
    if(!ownership || !("container" in ownership)) continue;
    const owner=ownership.container;
    const {sf,bindings}=mod;
    if(!sf.text.includes("@nestjs/microservices"))continue;
    const nest=(name:string)=>{
      const b=bindings.get(name);
      return b?.spec==="@nestjs/microservices"?b.imported:undefined;
    };
    const site=(n:ts.Node):Site=>({owner,ref:{file,offset:n.getStart(sf),line:sf.getLineAndCharacterOfPosition(n.getStart(sf)).line+1}});
    const caller=(n:ts.CallExpression):Site=>{
      const s=site(n);
      const member=ts.findAncestor(n.parent,ts.isFunctionLike);
      if(member && ts.isMethodDeclaration(member) && ts.isClassDeclaration(member.parent)){
        const line=sf.getLineAndCharacterOfPosition(member.getStart(sf)).line+1;
        const handler=member.parent.name?.text+"."+member.name.getText(sf);
        const found=routes.filter(x=>x.file===file&&x.handler===handler&&x.line===line);
        if(found.length===1)s.callerRoute={method:found[0].method,path:found[0].path,file,line};
      }
      return s;
    };
    const read=(n?:ts.Expression)=>{
      const s=n && (ts.isStringLiteralLike(n)?n.text:ts.isIdentifier(n)?constant(index,mod,n.text):undefined);
      return s && /^[\w.-]{1,100}$/.test(s)?s:undefined;
    };
    const pattern=(n?:ts.Expression)=>{
      if(!n||!ts.isObjectLiteralExpression(n))return read(n);
      const parts:string[]=[];
      for(const p of n.properties){
        if(!ts.isPropertyAssignment(p)||!(ts.isIdentifier(p.name)||ts.isStringLiteral(p.name))) return;
        const v=read(p.initializer);
        if(!v||!/^(cmd|event|role|action|type|name|version)$/.test(p.name.text))return;
        parts.push(p.name.text+"="+v);
      }
      if(parts.length&&parts.length<=5)return "{"+parts.sort().join(",")+"}";
    };
    for(const cls of sf.statements){
      if(!ts.isClassDeclaration(cls))continue;
      const clients=new Map<string,string>(), services=new Map<string,string[]>();
      const field=(p:ts.ParameterDeclaration|ts.PropertyDeclaration)=>{
        if(!ts.isIdentifier(p.name)||!p.type||!ts.isTypeReferenceNode(p.type))return;
        const type=nest(p.type.typeName.getText(sf));
        if(type)clients.set("this."+p.name.text,type);
      };
      for(const member of cls.members){
        if(ts.isConstructorDeclaration(member))member.parameters.forEach(field);
        if(ts.isPropertyDeclaration(member))field(member);
      }
      visit(cls,n=>{
        if(!ts.isBinaryExpression(n)||n.operatorToken.kind!==ts.SyntaxKind.EqualsToken)return;
        const call=n.right;
        if(!ts.isCallExpression(call)||!ts.isPropertyAccessExpression(call.expression))return;
        const x=call.expression;
        if(x.name.text==="getService" && clients.get(x.expression.getText(sf))==="ClientGrpc")
          add(services,n.left.getText(sf),read(call.arguments[0])??"");
      });
      visit(cls,n=>{
        if(!ts.isCallExpression(n))return;
        const x=n.expression;
        if(ts.isDecorator(n.parent)){
          const dec=nest(x.getText(sf));
          if(!dec||!["GrpcMethod","MessagePattern","EventPattern"].includes(dec))return;
          const method=n.parent.parent;
          if(!ts.isMethodDeclaration(method))return;
          const ref={...site(n)};
          ref.ref.note=method.name.getText(sf);
          if(dec==="GrpcMethod"){
            const svc=read(n.arguments[0]),name=n.arguments.length>1?read(n.arguments[1]):method.name.getText(sf);
            if(svc&&name)add(handlers,"gRPC:"+svc+"."+lower(name),ref);
            else skipped++;
          }else{
            const k=pattern(n.arguments[0]);
            if(k)add(handlers,(dec==="MessagePattern"?"send:":"emit:")+k,ref);
            else skipped++;
          }
          return;
        }
        if(!ts.isPropertyAccessExpression(x))return;
        const receiver=x.expression.getText(sf),op=x.name.text;
        const service=services.get(receiver);
        if(service){
          if(service.length===1&&service[0])calls.push({...caller(n),op:"gRPC",key:service[0]+"."+op});
          else skipped++;
        }else if(clients.get(receiver)==="ClientProxy"&&(op==="send"||op==="emit")){
          const key=pattern(n.arguments[0]);
          if(key)calls.push({...caller(n),op,key});
          else skipped++;
        }
      });
    }
  }
  if(!calls.length&&!skipped)return;
  const rpc=contracts(protos);
  let ambiguous=0,missing=0;
  const links=new Map<string,typeof result.view.relationships[number]>();
  for(const call of calls){
    const targets=handlers.get(call.op+":"+call.key)??[];
    const defs=call.op==="gRPC"?rpc.get(call.key)??[]:undefined;
    if(targets.length>1||(defs&&defs.length>1)){ambiguous++;continue;}
    if(!targets.length||defs?.length===0){missing++;continue;}
    const dest=targets[0];
    if(dest.owner===call.owner)continue;
    const protocol=call.op==="gRPC"?"gRPC":"ClientProxy."+call.op;
    const id=["service",call.op,call.owner,dest.owner].join(":");
    if(!links.has(id)){
      links.set(id,{id,source:call.owner,target:dest.owner,protocol,type:"service-candidate",
        label:protocol+" ?",basis:"INFERENCE",confidence:"low",detection:"unverified-service-target",
        metrics:[],evidenceCount:0});
      result.evidence[id]=[];
    }
    const link=links.get(id)!;
    link.evidenceCount++;
    const item:RelationshipEvidence={
      id:id+":"+link.evidenceCount,kind:"wiring",status:"unique",source:call.ref,
      target:{...dest.ref,handler:dest.ref.note},method:call.op,endpoint:defs?.[0].name??call.key,
      ...(call.callerRoute?{callerRoute:call.callerRoute}:{}),
      ...(defs?{contract:defs[0].ref}:{}),
      detection:"unverified-service-target",snapshot:result.view.provenance.snapshot.hash,
      analysisVersion:result.view.provenance.analysisVersion,
    };
    result.evidence[id].push(item);
  }
  for(const link of links.values()){
    link.metrics.push({key:"callSites",value:link.evidenceCount});
    result.view.relationships.push(link);
  }
  result.stats.relationships=result.view.relationships.length;
  if(ambiguous||missing||skipped)result.view.limitations.push(
    "service-unresolved ("+ambiguous+" ambiguous, "+missing+" missing contract or handler, "+skipped+" dynamic)");
}
