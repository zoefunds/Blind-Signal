"use client";
import Link from "next/link";
import {ArrowRight,ArrowUpRight,Check,Database,Fingerprint,LockKeyhole,ShieldCheck,Wallet} from "lucide-react";
import {IndexStatus} from "./ui";
import {useApi,type Envelope,money} from "@/lib/api";

type NetworkStats={services:string;settled:string;volume_atomic:string;refunded:string};
export function Landing(){
 const stats=useApi<Envelope<NetworkStats>>("/v1/explorer/stats",30000);
 const metrics=stats.data?[
  ["Active services",stats.data.data.services],
  ["Proof settlements",stats.data.data.settled],
  ["Settled test USDC",money(stats.data.data.volume_atomic)],
  ["Full refunds",stats.data.data.refunded],
 ]:null;
 return <>
  <section className="hero" aria-labelledby="home-title"><div className="hero-inner">
   <div className="hero-copy">
    <p className="hero-kicker"><span className="brand-bars"/> VERIFIED INTELLIGENCE · STELLAR TESTNET</p>
    <h1 id="home-title">Buy answers.<br/>Keep data private.</h1>
    <p className="hero-lede">Ask a precise question of a committed dataset. A real zero-knowledge proof verifies the answer on Stellar, then releases testnet USDC.</p>
    <div className="hero-actions">
     <Link href="/marketplace" className="button">Explore marketplace <ArrowRight size={17}/></Link>
     <Link href="/demo" className="button secondary">See the live process <ArrowUpRight size={16}/></Link>
    </div>
    <p className="hero-fineprint">Test assets have no monetary value. Source data remains with the provider.</p>
   </div>
   <div className="hero-metrics" aria-label="Live network figures">
    {metrics?metrics.map(([label,value])=><div className="hero-metric" key={label}><span>{label}</span><strong>{value}</strong></div>)
     :stats.isPending?Array.from({length:4},(_,i)=><div className="hero-metric hero-metric-skeleton" key={i}><span>Loading network data</span><strong>···</strong></div>)
     :<div className="hero-metric-error" role="alert">Live network figures are unavailable. <button type="button" onClick={()=>void stats.refetch()}>Try again</button></div>}
   </div>
  </div></section>

  <section className="landing-section landing-intro" aria-labelledby="intro-title"><div className="landing-inner">
   <div className="landing-intro-heading"><div><p className="eyebrow">THE MARKETPLACE</p><h2 id="intro-title">Make the decision.<br/>Leave the records.</h2></div><p>BlindSignal connects buyers to providers who publish a cryptographic commitment to private data. Every purchase fixes the question, snapshot, price and deadline before a proof is generated.</p></div>
   <div className="landing-trust-grid">
    <div><Fingerprint size={22}/><strong>Real proofs</strong><span>Generated for each funded job</span></div>
    <div><ShieldCheck size={22}/><strong>Chain verified</strong><span>Verified by the deployed contract</span></div>
    <div><Wallet size={22}/><strong>Atomic payment</strong><span>Official Testnet USDC or full refund</span></div>
   </div>
   {stats.data&&<IndexStatus data={stats.data}/>}
  </div></section>

  <section className="landing-landscape" aria-labelledby="landscape-title"><div className="landing-inner landscape-content">
   <div><p className="eyebrow">A BOUNDARY YOU CAN INSPECT</p><h2 id="landscape-title">Private facts become public confidence.</h2><p>The provider computes locally. Buyers receive a bounded YES or NO result and a receipt anyone can verify. The underlying records and exact total stay private.</p><Link href="/docs/privacy" className="button">Understand the privacy boundary <ArrowRight size={17}/></Link></div>
   <div className="landscape-proof-card"><span>VALID JOB FLOW · ILLUSTRATION</span>
    <div><Database size={21}/><strong>Committed snapshot</strong><Check size={17}/></div>
    <div><LockKeyhole size={21}/><strong>Local computation</strong><Check size={17}/></div>
    <div><ShieldCheck size={21}/><strong>On-chain verification</strong><Check size={17}/></div>
    <div><Wallet size={21}/><strong>USDC settlement</strong><Check size={17}/></div>
    <small>This explains the protocol; inspect a receipt for a confirmed job.</small>
   </div>
  </div></section>

  <section className="landing-section landing-process" aria-labelledby="process-title"><div className="landing-inner">
   <div className="section-heading"><p className="eyebrow">HOW IT WORKS</p><h2 id="process-title">A small answer. A strong guarantee.</h2><p>Proof-conditioned commerce, from a precise query to a verifiable receipt.</p></div>
   <div className="landing-process-grid">
    {[
     ["01","Choose a bounded question","Select an approved inventory or revenue threshold. The service card shows scope, price and snapshot age."],
     ["02","Fund a fixed job","Your wallet signs the exact escrow terms. The provider cannot change the threshold, price or snapshot afterward."],
     ["03","Verify the answer","The provider generates a fresh proof locally. Stellar verifies its public inputs against your job before payment."],
     ["04","Keep the receipt","Inspect the proof, ledger transaction and USDC movement. Expired unsettled jobs can be refunded in full."],
    ].map(([number,title,description])=><div className="process-card" key={number}><span className="process-number">{number}</span><div><h3>{title}</h3><p>{description}</p></div></div>)}
   </div>
   <Link href="/demo" className="button dark-button">See a real job <ArrowRight size={17}/></Link>
  </div></section>

  <section className="landing-section landing-solutions" aria-labelledby="solutions-title"><div className="landing-inner">
   <div className="section-heading"><p className="eyebrow">EXPLORE BLINDSIGNAL</p><h2 id="solutions-title">Built for precise decisions.</h2><p>Each path uses the same contract, proof and Testnet settlement rules.</p></div>
   <div className="solution-grid">
    <Link href="/marketplace" className="solution-card"><span className="solution-number">01</span><Database size={25}/><h3>Browse computations</h3><p>Check a committed inventory or revenue threshold with a real proof.</p><span className="solution-link">Explore services <ArrowUpRight size={16}/></span></Link>
    <Link href="/agents" className="solution-card"><span className="solution-number">02</span><ShieldCheck size={25}/><h3>Delegate with limits</h3><p>Authorize an agent with service, amount, lifetime and expiry limits on-chain.</p><span className="solution-link">View agent vaults <ArrowUpRight size={16}/></span></Link>
    <Link href="/provider" className="solution-card"><span className="solution-number">03</span><LockKeyhole size={25}/><h3>Provide private signals</h3><p>Publish commitments and generate proofs while source records stay local.</p><span className="solution-link">Open provider studio <ArrowUpRight size={16}/></span></Link>
   </div>
  </div></section>

  <section className="landing-section landing-proof" aria-labelledby="proof-title"><div className="landing-inner landing-proof-grid">
   <div><p className="eyebrow">VERIFIABLE BY DESIGN</p><h2 id="proof-title">Inspect every guarantee.</h2><p>Open contracts, public proof receipts and confirmed Testnet transactions. A proof verifies computation against a snapshot; dataset provenance remains provider self-attested.</p><Link href="/docs" className="button">Read the developer docs <ArrowUpRight size={16}/></Link></div>
   <pre className="code">{`const client = new BlindSignalClient(manifest, signer);
const quote = await client.quote(serviceId, threshold);
const funded = await client.createDirectJob(quote);
// SUCCESS follows ledger confirmation.
const receipt = await client.verifyReceipt(jobId);`}</pre>
  </div></section>

  <section className="landing-final" aria-labelledby="final-title"><div className="landing-inner"><p className="hero-kicker"><span className="brand-bars"/> START WITH A QUESTION</p><h2 id="final-title">Better decisions begin with verifiable answers.</h2><p>Find a service, review its exact terms and see proof become payment on Stellar Testnet.</p><div className="hero-actions"><Link href="/marketplace" className="button">Explore marketplace <ArrowRight size={17}/></Link><Link href="/demo" className="button secondary">View live demo <ArrowUpRight size={16}/></Link></div></div></section>
  <div className="landing-wordmark" aria-hidden="true"><span className="brand-bars"/> BLINDSIGNAL</div>
 </>;
}
