import test from "node:test";
import assert from "node:assert/strict";
import {factsFromTexts} from "../src/infrastructure/c4/repositoryFacts.ts";
import {analyzeFacts} from "../src/infrastructure/c4/analyze.ts";
const manifest=JSON.stringify({dependencies:{"@nestjs/core":"10","@nestjs/microservices":"10"}});
const app='import {NestFactory} from "@nestjs/core"; NestFactory.createMicroservice(AppModule);';
function analyse(body,handler,extra={}){
 const files={"a/package.json":manifest,"b/package.json":manifest,
 "a/main.ts":app+'import {ClientProxy,ClientGrpc} from "@nestjs/microservices"; class A { constructor(private client:ClientProxy,private grpc:ClientGrpc){} run(){'+body+'}}',
 "b/main.ts":app+'import {GrpcMethod,MessagePattern,EventPattern} from "@nestjs/microservices"; class B {'+handler+'}',...extra};
 const {facts,index}=factsFromTexts(Object.keys(files),new Map(Object.entries(files)));
 const result=analyzeFacts(facts,index,{system:{name:"App"},snapshot:{hash:"abcdef0",fullHash:"a".repeat(40)},componentsAvailable:true});
 assert.equal(result.detection.containers.length,2);
 return result.view.relationships.filter(r=>r.type==="service-candidate").map(r=>[r.protocol,result.evidence[r.id]]);
}
test("ClientProxy preserves direction and distinguishes send from emit",()=>{
 const r=analyse("this.client.send({cmd:'user'},1);this.client.emit('login',2);","@MessagePattern({cmd:'user'}) get(){} @EventPattern('login') event(){}");
 assert.deepEqual(r.map(([p,e])=>[p,e[0].source.file,e[0].target.handler]),[["ClientProxy.send","a/main.ts","get"],["ClientProxy.emit","a/main.ts","event"]]);
});
test("no guessing from payload, wrong operation, dynamic key, or multiple receivers",()=>{
 assert.deepEqual(analyse("this.client.emit('find',1);this.client.send(foo,1);this.client.send('x',2)","@MessagePattern('find') get(){} @MessagePattern('x') a(){} @MessagePattern('x') b(){}"),[]);
});
test("gRPC needs a unique contract and receiver",()=>{
 const call="this.stub=this.grpc.getService('Users');this.stub.find(1)",handler="@GrpcMethod('Users','Find') find(){}";
 const proto="package users; service Users {\n rpc Find (Req) returns (Res); }";
 assert.deepEqual(analyse(call,handler),[]);
 assert.deepEqual(analyse(call,handler,{"x.proto":proto,"y.proto":proto}),[]);
 const [[,items]]=analyse(call,handler,{"x.proto":proto});
 assert.deepEqual(items[0].contract,{file:"x.proto",line:2});
});
