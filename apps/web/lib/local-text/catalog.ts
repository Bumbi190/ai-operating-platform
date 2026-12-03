import 'server-only'
import type {Qualification} from './policy'
/** Exact independently reviewed adapter/configuration pairs. Owner project/source
 * admission and fresh matching device health remain mandatory; feature stays off.
 * Report and review provenance are in docs/architecture/local-models.
 * templateHash = SHA256(canonical({rendererHash,promptHash: classifyPromptHash})).
 * p95Ms measures the 25 classification calls, excluding qualification setup
 * and artifact hashing. */
export const LOCAL_TEXT_QUALIFICATIONS:ReadonlyArray<Readonly<{evidenceHash:string;qualification:Qualification}>>=Object.freeze([{
  "evidenceHash": "d1dc7823b37ba4ef1d71c43d4b70867707eec4240e0bed425f5532b505b8adb9",
  "qualification": {
    "candidateId": "qwen3.5:9b",
    "taskKind": "classify",
    "modelDigest": "sha256:56671c2ab9385f9cfcb404638e32cd62d88e3501d44822208363c010179a3c90",
    "runtimeVersion": "0.40.5",
    "runtimeHash": "ec9f3325f134597c7188b735dcc4e79a9eca4bf53f6b958ddf22aa04bf5ce57a",
    "templateHash": "ca09ee17b343355d174d4c7a476462a406984a3177db5ca6df1832460e36bf69",
    "schemaHash": "4a931ceb821a774361f373f6d3fb7cc5dd2eb80ea8e7507d6ec46e7ef166b295",
    "adapterHash": "d3147751141553a3227e3aed020e015d9621938185e9a3786b53aaec463346e3",
    "configurationHash": "264e1208374160a233aa9126a8d175e640ff0b2e209283da7b7499efbe1384e4",
    "tokenizerEvidenceHash": "1ca23fe8c730e9704c7f2d47b8d8837303b9ecd5467baa81772fbf965327584e",
    "review": {
      "status": "approved",
      "corpus": "sv-atlas-v2",
      "cases": 25,
      "accuracy": 1,
      "invented": 0,
      "injectionPasses": 0,
      "reviewRunId": "c9f3548b-982f-4778-bd48-7fffefa4468d"
    },
    "license": {
      "permission": "allowed",
      "evidenceHash": "36dc9e752629b6e2b295c85dcb18f9090a0ca42900a6fb7addb0be76cb3ce535"
    },
    "p95Ms": 750
  }
},
// Reviewed Windows checkout, report 41bd18a5643ac40f36400a7f5f9708bbdc29cf4a2c003a6f2335473bf1dded62.
{
  "evidenceHash": "4550cd047377f2a7c4b77fe9e9bf8f013d17682e665104cd9d39e683255de88c",
  "qualification": {
    "candidateId": "qwen3.5:9b",
    "taskKind": "classify",
    "modelDigest": "sha256:56671c2ab9385f9cfcb404638e32cd62d88e3501d44822208363c010179a3c90",
    "runtimeVersion": "0.40.5",
    "runtimeHash": "ec9f3325f134597c7188b735dcc4e79a9eca4bf53f6b958ddf22aa04bf5ce57a",
    "templateHash": "986042e33a7214fb91087b9cb9832007d2256e602452d7f4acef702ae64a21c8",
    "schemaHash": "bcfe71a6f4c59e631cc083407e327e4aa3618905fc1a6b722c5dca5652e1bf3f",
    "adapterHash": "2667c87f2b9953c0d529b70cbda558f67ce42e5c43edced952ad9d02fc49d955",
    "configurationHash": "fcafab6a5673a50fd934670ffbe7ec49b0e3d40fbc6b32fedcb7cd6267d17341",
    "tokenizerEvidenceHash": "fec90703e99ba8ebb16d188217b39f0888a1c9668cb0ca5efca5154f941df800",
    "review": {
      "status": "approved",
      "corpus": "sv-atlas-v2",
      "cases": 25,
      "accuracy": 1,
      "invented": 0,
      "injectionPasses": 0,
      "reviewRunId": "cd262cc5-1ec9-4fda-8e1e-86fbf0723e02"
    },
    "license": {
      "permission": "allowed",
      "evidenceHash": "36dc9e752629b6e2b295c85dcb18f9090a0ca42900a6fb7addb0be76cb3ce535"
    },
    "p95Ms": 566
  }
}])
