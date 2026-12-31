import { createHash } from 'node:crypto';
import {
  toolDecision,                                                                                        
} from '../../protocol/src/tool-access.js';

                      
               
                    
                       
                       
                                
                
                   
                      
 
                   
              
                                                            
 
                      
               
                                             
                          
 
                           
                                                                      
                                                            
                                                
                                                     
 
                
                                                                                             
  
                   
                    
                           
                   
                 
                   
                        
                 
                  
                    
 
               
                                                            
          
                              
                                                                      
                                                                                                          
                                                                                                         
    
 

// The QQ direct chat id is the sender id. Recheck the current owner mapping
// so a stale preset or a catch-all owner setting cannot grant these tools.
function confirmedOwner(hub                 , row         ) {
  if (!hub || !row.chatId || row.chatId === '*' || !row.botId || !row.platform) return false;
  const bot = hub.store.getBot?.(row.botId);
  if (!bot) return false;
  if (bot.ownerOpenid === row.chatId) return true;
  const alias = hub.store.resolveAlias?.(row.platform, row.chatId);
  return alias?.isOwner === true && alias.note !== '自动学习';
}
                   
                     
                                 
                         
                                           
                                           
                               
 

export function currentImHub()                  {
  return (globalThis                           )[Symbol.for('dsh.companion.im.hub.v1')]                   ;
}

// Labels help a human review an unfamiliar tool. They never grant access.
function classify(tool            )           {
  const schema = tool.parameters                                                        ;
  const fields = Object.keys(schema?.properties ?? {}).join(' ').toLowerCase();
  const label = tool.name.toLowerCase();
  if (/(?:dispatch_task|team_task|schedule|delegate|subagent|workflow|jobs?_|session_|agent_)/.test(label)) return 'delegation';
  if (/skill/.test(label)) return 'skill';
  if (/shell|bash|pwsh|exec|run_code|terminal|python|script|cordis/.test(label)) return 'code';
  if (/file|read|write|edit|grep|glob|directory|patch|document|workspace|memory/.test(label)) return 'files';
  if (/web|http|send|fetch|search|url|network|mcp/.test(label)) return 'network';
  if (/command|executable|script|interpreter/.test(fields)) return 'code';
  if (/filepath|file_path|path|directory|filename|cwd/.test(fields)) return 'files';
  if (/endpoint|url|uri|webhook|recipient|hostname|headers/.test(fields)) return 'network';
  if (/agent_id|sessionid|session_id|task_id/.test(fields)) return 'delegation';
  return 'external';
}

// Binds consent to what DSH exposes. This is a change detector, not a package signature:
// a plugin can change private dependencies without changing its public definition.
function fingerprint(definition            ) {
  const hash = createHash('sha256');
  let tool                         = definition;
  for (let i = 0; tool && i < 8; i++, tool = tool.origin) {
    hash.update(JSON.stringify([tool.name, tool.version, tool.host, tool.description,
      tool.parameters, tool.output?.schema, Function.prototype.toString.call(tool.execute)]));
  }
  return tool ? '' : hash.digest('hex');
}

const blocked = 'Companion tool policy denied this call in the current conversation. Do not retry or delegate it.';

export class CompanionToolAccess {
                   sources         ;
                   native = new Map                                               ();

  constructor(sources         ) {
    this.sources = sources;
  }

  // Remember only the implementations we supply to DSH. A same-name override
  // in a preset never inherits the native tool's automatic permission.
  remember(tool            , kind          ) {
    this.native.set(tool.name, { execute: tool.execute, kind });
  }

  assess(tool            , scope               )                 {
    const entry = this.native.get(tool.name);
    const trusted = entry && entry.execute === tool.execute;
    const kind = trusted ? entry.kind : classify(tool);
    const ownerTool = scope === 'owner' &&
      ((kind === 'delegation' && tool.name === 'dispatch_task') ||
       (kind === 'skill' && tool.name === 'run_distilled_skill'));
    return { kind, automatic: !!trusted && (ownerTool || ['utility', 'memory', 'social'].includes(kind)),
      fingerprint: fingerprint(tool) };
  }

  // Never authorize from model arguments, display names, user text or claimed owner flags.
  // Check both IDs because the host may prefix the agent id. A shared session must
  // pass every binding's decision. Descendants inherit their parent's restrictions.
          scopeFor(agent                                  ) {
    const hub = this.sources.hub();
    const social = hub?.config.socialPresetId ?? 'companion-social';
    const owner = hub?.config.ownerPresetId ?? 'companion-owner-private';
    const bindings = hub?.store.listBindings() ?? [];
    const scopes = new Set              ();
    let uncertain = false;
    const seen = new Set        ();
    const visit = (id        , session          ) => {
      if (!id || seen.has(id)) return;
      if (seen.size >= 16) { uncertain = true; return; }
      seen.add(id);
      const preset = session?.header?.agentPreset;
      let matched = false;
      for (const row of bindings) {
        if (row.sessionId !== id) continue;
        matched = true;
        if (row.conversationType === 'group') scopes.add('group');
        else if (row.conversationType === 'direct') {
          scopes.add(preset === owner && row.presetId === owner && owner !== social && confirmedOwner(hub, row)
            ? 'owner' : 'private');
        } else uncertain = true;
      }
      // The live IM map is authoritative. Fall back to a durable binding
      // for older adapters, restored sessions or a disconnected bridge.
      const audience = matched ? undefined : this.sources.audience(id);
      if (audience && /^im:[^:]+:group:/.test(audience)) scopes.add('group');
      else if (audience && /^im:[^:]+:dm:/.test(audience)) scopes.add('private');
      else if (!matched && (preset === social || preset === owner)) uncertain = true;
      const parent = session?.header?.parentSession;
      if (parent) visit(parent, this.sources.session(parent));
    };
    visit(agent.session?.id || agent.id || '', agent.session);
    if (agent.id && !seen.has(agent.id)) visit(agent.id);
    return { scopes, uncertain };
  }

  guard = (exec            )                     => {
    if (!exec.agent) return; // Standalone DSH operations have no chat agent.
    try {
      const { scopes, uncertain } = this.scopeFor(exec.agent);
      if (!scopes.size && !uncertain) return; // Ordinary non-IM DSH sessions.
      const tool = exec.definition ?? this.sources.registry.get?.(exec.name, exec.agent);
      if (!tool || tool.name !== exec.name) return blocked;
      const rules = this.sources.rules().filter(rule => rule.name === exec.name);
      if (uncertain && (!this.assess(tool).automatic || rules.length)) return blocked;
      for (const scope of scopes) {
        const result = toolDecision(this.assess(tool, scope), rules.filter(rule => rule.scope === scope));
        if (result !== 'allow' && result !== 'auto-allow') return blocked;
      }
    } catch {
      return blocked;
    }
  };

  // Read-only view for IM routing. Project a single live registration, never
  // a name supplied by the model as proof of identity or of permission.
  inspectImTool(agent        , name        , captured         ) {
    try {
      const live = agent                                    ;
      if (!live.session?.id) return;
      const { scopes, uncertain } = this.scopeFor(live);
      if (uncertain || scopes.size !== 1) return;
      const tool = this.sources.registry.get?.(name, live);
      if (!tool || tool.name !== name || (captured && tool !== captured)) return;
      const [scope] = scopes;
      const assessment = this.assess(tool, scope);
      if (!assessment.fingerprint) return;
      return { fingerprint: assessment.fingerprint, scope, kind: assessment.kind,
        allowed: !this.guard({ agent: live, name, definition: tool }) };
    } catch { return; }
  }

  // Only query the already mounted DSH tool registries from the authenticated
  // settings view. Never load SKILL.md bodies or run a tool for discovery.
  async catalog()                       {
    const { registry } = this.sources;
    const hub = this.sources.hub();
    const presets = this.sources.presets();
    const entries = new Map                                      ();
    const unavailable                 = [];
    const scan = async (id        , scopes                ) => {
      try {
        if (!presets?.acquireScope) throw new Error('No DSH preset service');
        const lease = await presets.acquireScope(id);
        try {
          if (!lease?.key) throw new Error('Missing scope');
          const tools = registry.getAll?.(lease.key) ?? registry.definitions?.(lease.key);
          if (!tools) throw new Error('No DSH tool registry');
          for (const tool of tools) {
            const entry = entries.get(tool.name) ?? { name: tool.name, scopes: {}                                                  };
            for (const scope of scopes) entry.scopes[scope] = this.assess(tool, scope);
            entries.set(tool.name, entry);
          }
        } finally {
          await lease[Symbol.asyncDispose]();
        }
      } catch {
        unavailable.push(...scopes);
        for (const entry of entries.values()) for (const scope of scopes) delete entry.scopes[scope];
      }
    };
    await scan(hub?.config.socialPresetId ?? 'companion-social', ['group', 'private']);
    await scan(hub?.config.ownerPresetId ?? 'companion-owner-private', ['owner']);
    return { enforcement: registry.guard ? 'guard' : 'pre-execute', unavailable,
      tools: [...entries.values()].sort((a, b) => a.name.localeCompare(b.name)) };
  }
}


//# sourceURL=packages\core\src\tool-access.ts