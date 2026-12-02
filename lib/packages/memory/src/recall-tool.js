                                                                                      
                                                                   

                                    
                          
                           
                          
 

                                     
                          
                            
                                              
                               
                               
                                           
 

                                   
                          
                          
                                         
                            
                                 
                               
                                      
                                                        
                                                         
                                                                             
                          
 

export function executeRecallRead(
  storage                  ,
  scope   
                            
                                
                                                              
                                              
   ,
  req                   ,
  nowIso         ,
)                   {
  const cleanHandle = typeof req.handle === 'string' ? req.handle.trim() : '';
  if (!cleanHandle) {
    return {
      found: false,
      handle: String(req.handle ?? ''),
      errorCode: 'INVALID_HANDLE',
      error: 'Recall handle must be a non-empty string (e.g. mem/..., ep/..., slice/..., person/...)',
    };
  }

  const found = storage.getRecallObjectWithAcl(cleanHandle, scope);
  if (!found) {
    return {
      found: false,
      handle: cleanHandle,
      errorCode: 'HANDLE_NOT_FOUND_OR_UNAUTHORIZED',
      error: `Recall handle "${cleanHandle}" not found or outside authorized 3D scope`,
    };
  }

  const fullText =
    found.detail && typeof found.detail.content === 'string'
      ? found.detail.content
      : found.object.previewText;
  const offset = Math.max(0, Math.floor(req.offset ?? 0));
  const limit = Math.max(200, Math.min(8000, Math.floor(req.limit ?? 4000)));
  const contentSlice = fullText.slice(offset, offset + limit);
  const nextOffset = offset + limit < fullText.length ? offset + limit : null;

  // STRICT ACTIVE-ONLY ACCESS REINFORCEMENT (page 0 ONLY so cursor pagination never double-counts!)
  let reinforcedOnPage0 = false;
  if (offset === 0) {
    const ts = nowIso ?? new Date().toISOString();
    if (found.object.targetTable === 'memories') {
      reinforcedOnPage0 = storage.living.reinforceMemoryExplicit(found.object.targetPk, ts);
    } else if (
      found.object.targetTable === 'rsi_map_elites' ||
      found.object.targetTable === 'concept_crystals' ||
      found.object.targetTable === 'executable_skills'
    ) {
      reinforcedOnPage0 = storage.cognitive.reinforceCognitiveObject(
        found.object.targetTable,
        found.object.targetPk,
        ts,
      );
    }
  }

  const linked                       = [];
  const seen = new Set        ();

  for (const edge of found.outgoingEdges) {
    const h = String(edge.dst_handle);
    const et = String(edge.edge_type);
    const key = `out|${h}|${et}`;
    if (seen.has(key)) continue;
    seen.add(key);
    linked.push({
      handle: h,
      edgeType: et,
      direction: 'outgoing',
      objectType: edge.object_type ? String(edge.object_type) : undefined,
      previewText: String(edge.preview_text ?? ''),
      instructionHint: edge.instruction_hint == null ? null : String(edge.instruction_hint),
    });
  }

  for (const edge of found.incomingEdges) {
    const h = String(edge.src_handle);
    const et = String(edge.edge_type);
    const key = `in|${h}|${et}`;
    if (seen.has(key)) continue;
    seen.add(key);
    linked.push({
      handle: h,
      edgeType: et,
      direction: 'incoming',
      objectType: edge.object_type ? String(edge.object_type) : undefined,
      previewText: String(edge.preview_text ?? ''),
      instructionHint: edge.instruction_hint == null ? null : String(edge.instruction_hint),
    });
  }

  let metadata                                     ;
  if (found.detail) {
    if (found.object.targetTable === 'memories') {
      metadata = {
        kind: found.detail.kind,
        epistemicKind: found.detail.epistemic_kind,
        eventAt: found.detail.event_at,
        ingestedAt: found.detail.ingested_at,
        validTo: found.detail.valid_to,
        status: found.detail.status,
        supersededBy: found.detail.superseded_by,
        halfLifeDays: found.detail.half_life_days,
        hitCount: Number(found.detail.hit_count ?? 0) + (reinforcedOnPage0 ? 1 : 0),
        validatedCount: found.detail.validated_count,
        relevancy: found.detail.relevancy,
      };
    } else if (found.object.targetTable === 'episodic_anchors') {
      metadata = {
        anchorId: found.detail.anchor_id,
        memId: found.detail.mem_id,
        sessionId: found.detail.session_id,
        startSeq: found.detail.start_seq,
        endSeq: found.detail.end_seq,
        speakerPersonId: found.detail.speaker_person_id,
        occurredAt: found.detail.occurred_at,
      };
    } else if (found.object.targetTable === 'persons') {
      metadata = {
        personId: found.detail.person_id,
        canonicalName: found.detail.canonical_name,
        updatedAt: found.detail.updated_at,
      };
    } else if (found.object.targetTable === 'idiographic_user_models') {
      metadata = {
        modelId: found.detail.model_id,
        version: found.detail.version,
        status: found.detail.status,
        predictionErrorEma: found.detail.prediction_error_ema,
        updatedAt: found.detail.updated_at,
      };
    } else if (found.object.targetTable === 'concept_crystals') {
      metadata = {
        crystalId: found.detail.crystal_id,
        kind: found.detail.kind,
        name: found.detail.name,
        status: found.detail.status,
        confidence: found.detail.confidence,
        parentCrystalId: found.detail.parent_crystal_id,
        supersededBy: found.detail.superseded_by,
        halfLifeDays: found.detail.half_life_days,
        activeAccessCount: Number(found.detail.active_access_count ?? 0) + (reinforcedOnPage0 ? 1 : 0),
      };
    } else if (found.object.targetTable === 'rsi_map_elites') {
      metadata = {
        policyId: found.detail.policy_id,
        nicheKey: found.detail.niche_key,
        targetLayer: found.detail.target_layer,
        patchKind: found.detail.patch_kind,
        status: found.detail.status,
        qdScore: found.detail.qd_score,
        signedBaselineHash: found.detail.signed_baseline_hash,
        halfLifeDays: found.detail.half_life_days,
        activeAccessCount: Number(found.detail.active_access_count ?? 0) + (reinforcedOnPage0 ? 1 : 0),
      };
    } else if (found.object.targetTable === 'executable_skills') {
      metadata = {
        skillId: found.detail.skill_id,
        toolName: found.detail.tool_name,
        skillKind: found.detail.skill_kind,
        status: found.detail.status,
        codeSha256: found.detail.code_sha256,
        verifiedAt: found.detail.verified_at,
        halfLifeDays: found.detail.half_life_days,
        activeAccessCount: Number(found.detail.active_access_count ?? 0) + (reinforcedOnPage0 ? 1 : 0),
      };
    }
  }

  return {
    found: true,
    handle: found.object.handle,
    objectType: found.object.objectType,
    preview: found.object.previewText,
    contentSlice,
    totalChars: fullText.length,
    nextOffset,
    metadata,
    linkedHandles: linked,
  };
}


//# sourceURL=packages\memory\src\recall-tool.ts