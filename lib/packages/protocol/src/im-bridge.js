/**
 * CompanionBridgeContract v1 — Channel-Agnostic IM & Frontend Bridge Protocol
 *
 * Shared frozen contract between `psyche-core` (`dsh-companion-lab`) and companion
 * IM/UI adapters (e.g. `dsh-companion-im` for Tencent Official QQ Bot, optional
 * OneBot v11, and deeply coupled DSH session-window IM frontends).
 *
 * Hard Architectural Invariants preserved for Phase 2 (`psyche-core` ①②④):
 *   1. Zero IM Coupling inside `psyche-core`: all platform encoding (SILK, chunked
 *      uploads, passive msg_id window tracking, WebSocket/Webhook) lives in IM adapters.
 *   2. Frozen L0 & Constant `tools_hash`: any Phase 2 module extension MUST dispatch
 *      through static tools and L3 context slots rather than mutating L0 or tool schemas.
 *   3. Single-Writer SQLite: IM adapters interact with `psyche-core` exclusively via
 *      `PsycheCompanionBridgeService` (in-process Cordis service) or same-origin HTTP/SSE.
 */

                                                           
                                                                 

export const COMPANION_BRIDGE_CONTRACT_VERSION = 1         ;
export const PSYCHE_COMPANION_SERVICE_KEY = 'psycheCompanion'         ;

                                                                                  

/**
 * Platform delivery & reception capabilities declared by an IM transport so
 * `psyche-core` can shape outbound segmentation, media intent, and proactive plans
 * without hardcoding platform-specific assumptions.
 */
                                      
                                    
                                            
                                          
                                          
                                        
                                     
                                  
                                      
                                       
                                 
                                      
                                            
                                            
                                       
 

export const QQ_OFFICIAL_DEFAULT_CAPABILITIES                      = Object.freeze({
  platform: 'qq_official',
  maxPassiveBubblesPrivate: 4,
  maxPassiveBubblesGroup: 5,
  passiveWindowPrivateMs: 60 * 60_000,
  passiveWindowGroupMs: 5 * 60_000,
  supportsMarkdown: true,
  supportsImage: true,
  supportsVoiceSilk: true,
  supportsVoiceAudio: false,
  supportsFile: true,
  supportsProactive: true,
  supportsNonMentionGroup: false,
  supportsTypingIndicator: true,
  supportsQuoteReply: true,
});

export const LOCAL_IM_DEFAULT_CAPABILITIES                      = Object.freeze({
  platform: 'local_im',
  maxPassiveBubblesPrivate: 6,
  maxPassiveBubblesGroup: 6,
  passiveWindowPrivateMs: 24 * 60 * 60_000,
  passiveWindowGroupMs: 24 * 60 * 60_000,
  supportsMarkdown: true,
  supportsImage: true,
  supportsVoiceSilk: false,
  supportsVoiceAudio: true,
  supportsFile: true,
  supportsProactive: true,
  supportsNonMentionGroup: true,
  supportsTypingIndicator: true,
  supportsQuoteReply: true,
});

                                                                         

                                         
                                       
                             
                             
                              
                              
                        
                            
 

/** Optional narrowing of background material for a spontaneous social turn. */
                                                                     

/** Ephemeral local context, oldest first. 0 = delivered assistant, 1 = current
 * speaker, 2+ = other participants. These ordinals are never identity evidence. */
                                   
                           
                         
                        
                          
                            
                             
                                                         
                             
 

/** Transient QQ evidence. Never forward message text or quote content. */
                                   
                             
                              
                         
                          
                           
                        
                                                 
                                                                                        
 

                                           
                                    
                         
                          
                                                
                            
                               
                                      
                              
                        
                                    
                                                                       
                                     
                             
                                     
                                     
                                
                                                           
                                  
 

                                        
                                
                                     
                                   
                                
                                    
                                                                        
                                           
                                       
                                          
                            
                              
                           
                           
                                    
                                    
    
 

/**
 * Multimodal outbound segment union.
 * Phase 1 uses `text`, `image`, `voice`, `file`; Phase 2 (`psyche-core` ①②) populates
 * `sticker` (emotion/tag matched) and rich `voice` (TTS orchestration) seamlessly.
 */
                             
     
                            
                             
                            
                               
                                              
     
     
                             
                             
                                  
                            
                                 
                            
                               
     
     
                               
                             
                                  
                           
                                  
                            
                               
     
     
                             
                             
                            
                                  
                                    
                                 
                                
                                
                               
     
     
                            
                             
                                 
                                 
                                 
                               
      

                                   
                                                                     
                          
                             
                          
                              
                                
                                 
                                                
                                
                                
                                          
                                        
                          
                                                            
                            
                                
 

                                        
                                                           
                           
                             
                           
                                  
                              
                                
                                            
                                                  
                                                                                   
                                                
                                        
                                 
 

                                          
                             
                          
                              
                                          
                                
                        
                                
                             
                                    
                                        
 

                                                                                                             

                                     
                                   
                                         

                                           
                                                                     
                             
                          
                            
                                   
                                 
                       
                                                              
                            
                              
                         
                           
                            
                          
                             
                             
    
                              
                                             
                                         
                                           
    
                                                             
                         
                            
                                
                                           
                                            
                                          
           
                                                     
                                                             
                                
 

                                    
     
                                        
                                 
                          
                                      
     
     
                                        
                                 
                          
                                              
     
     
                                         
                                 
                          
                              
                                  
                                             
                                            
     
     
                                          
                                 
                              
                          
                                                                
     
     
                                       
                                        
                                  
                          
                                                
      

/**
 * KV-Cache-Safe Phase 2 Extension Hook Contract (for ④ hot-reloadable modules).
 * Guarantees L0 immutability and constant `tools_hash` when user modules hot-reload.
 */
                                                 
                      
                           
                             
                                   
                        
                                       
                                                                                  
                             
                           
                                                                  
                                        
                               
                                     
                              
                                               
 

/**
 * In-process Cordis service contract provided by `dsh-companion-lab` (`psyche-core`)
 * under service name `'psycheCompanion'` and consumed by `dsh-companion-im`.
 */
                                               
                                                                                     
                                                                   
                                                                       
                
                                                            
                                       
                                                                     
                                 
                                                                                                               
                           
                               
                                                
                                             
                                                        
                             
                                     
                                                                          
                                                          
                                                            
                                                                                                 
                                                                                                                   
                                                                 
                         
                   
                             
                      
                           
                              
                      
                        
                             
                               
                             
                                        
                                           
                                                         
                             
                       
                                                      
                                             
                                                               
                                                                                  
                                                                                                          
                                 
                                
                             
                                
                                             
                          
                                   
                              
                                             
                                                                                   
                                                                                 
                            
                               
                            
                                
                                  
      
 


//# sourceURL=packages\protocol\src\im-bridge.ts