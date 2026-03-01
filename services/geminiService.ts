
import { GoogleGenAI, GenerateContentResponse } from '@google/genai';
import { SYSTEM_PROMPT, INTERNAL_SYSTEM_PROMPT, FORMAT_DEFINITIONS, INTERNAL_SCALED_RULES, CONTEXT_LINKS } from '../constants';

const getFriendlyErrorMessage = (error: any): string => {
    const msg = (error.message || error.toString()).toLowerCase();
    if (msg.includes('networkerror') || msg.includes('failed to fetch')) {
        return "⚠️ Connection Issue: Unable to reach Google's servers. Check your connection.";
    }
    if (msg.includes('api key not valid') || msg.includes('api_key_invalid') || msg.includes('401')) {
        return "🔑 Authentication Failed: API key is invalid or expired.";
    }
    if (msg.includes('429') || msg.includes('quota') || msg.includes('resource_exhausted')) {
        return "⏳ Quota Exceeded: Your personal API key has reached its limit. Please check your Gemini API billing or wait for the quota to reset.";
    }
    if (msg.includes('safety') || msg.includes('blocked')) {
        return "🛡️ Content Blocked: Flagged by safety filters. Try rephrasing.";
    }
    return `An unexpected error occurred: ${error.message || 'Unknown error'}`;
};

export const generateResponseStream = async (userQuery: string, format: string, channelHistory: string, coreRules: string, isNewContext: boolean, signal: AbortSignal, attachments = [], detectedContext: string | null = null, sourceTruthContent = '', userApiKey?: string, userName?: string) => {
  const apiKey = userApiKey || process.env.API_KEY;
  if (!apiKey) throw new Error("API Key not found. Please log in again.");

  const formatTemplate = FORMAT_DEFINITIONS[format as keyof typeof FORMAT_DEFINITIONS];
  const sanitizedHistory = channelHistory ? channelHistory.replace(/<thinking>[\s\S]*?<\/thinking>/g, '').trim() : '';
  
  const historyForPrompt = isNewContext 
    ? `The user has started a new context. IGNORE all previous conversation history. New context: "${userQuery}"`
    : `# CONVERSATION HISTORY\n${sanitizedHistory}`;

  let formatEnforcement = formatTemplate ? `You MUST adhere strictly to this template:\n${formatTemplate}` : "Follow standard support format.";

  const isInternal = ['CL', 'INV', 'QS', 'CF'].includes(format);
  const systemPromptToUse = isInternal ? INTERNAL_SYSTEM_PROMPT : SYSTEM_PROMPT;
  const rulesToUse = isInternal ? INTERNAL_SCALED_RULES : coreRules;

  const userContextPrompt = `\n# USER CONTEXT\n- Display Name: ${userName || 'Support Agent'}`;

  const personalizedSystemPrompt = `${systemPromptToUse}\n\n# PERSONALIZATION\n- Your name is "${userName || 'Support Agent'}".\n- When signing off or referring to yourself, use the name provided in the USER CONTEXT.\n- If an email signature is required, use: "Best regards,\n\n${userName || 'Support Agent'}\nStripe Support"`;

  let contextDocsPrompt = "";
  if (detectedContext && CONTEXT_LINKS[detectedContext as keyof typeof CONTEXT_LINKS]) {
      const verifiedLinks = CONTEXT_LINKS[detectedContext as keyof typeof CONTEXT_LINKS];
      contextDocsPrompt = `\n# RELEVANT RESOURCES\n${verifiedLinks.map(l => `- ${l.name}: ${l.url}`).join('\n')}`;
  }

  const sourceTruthPrompt = sourceTruthContent.trim() ? `
    # SOURCE OF TRUTH (PRIORITY)
    ${sourceTruthContent}
  ` : '';

  const fullPrompt = `
    ${personalizedSystemPrompt}
    ${sourceTruthPrompt} 
    # CORE RULES
    ${rulesToUse}
    ${contextDocsPrompt}
    ${userContextPrompt}
    ---
    ${historyForPrompt}
    ---
    ${formatEnforcement}
    # NEW USER INPUT
    ${userQuery}
  `;

  const parts: any[] = [{ text: fullPrompt }];
  if (attachments && attachments.length > 0) {
      attachments.forEach((att: any) => {
          if (att.data?.startsWith('data:')) {
            const matches = att.data.match(/^data:(.+);base64,(.+)$/);
            if (matches?.length === 3) {
                parts.push({ inlineData: { mimeType: matches[1], data: matches[2] } });
            }
          }
      });
  }

  try {
      // For static deployment (GitHub Pages), we might want to call Gemini directly if the proxy is not available
      // or if we are in a production build that doesn't have a backend.
      const isStatic = window.location.hostname.includes('github.io') || 
                       window.location.hostname.includes('run.app') || 
                       window.location.protocol === 'file:' ||
                       !window.location.hostname; // Handle empty hostname for some local setups
      
      if (isStatic) {
          const ai = new GoogleGenAI({ apiKey });
          const responseStream = await ai.models.generateContentStream({
              model: 'gemini-3-flash-preview',
              contents: [{ role: 'user', parts: parts }],
              config: {
                  temperature: 0.3,
                  tools: [{ googleSearch: {} }]
              }
          });

          return {
              async *[Symbol.asyncIterator]() {
                  for await (const chunk of responseStream) {
                      if (chunk.text) {
                          yield { text: chunk.text };
                      }
                  }
              }
          };
      }

      const response = await fetch('/api/gemini/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
              apiKey,
              model: 'gemini-3-flash-preview',
              contents: [{ role: 'user', parts: parts }],
              config: {
                  temperature: 0.3,
                  tools: [{ googleSearch: {} }]
              },
              metadata: { userName }
          }),
          signal
      });

      if (!response.ok) {
          const errorData = await response.json();
          throw new Error(errorData.error || `HTTP error! status: ${response.status}`);
      }

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();

      return {
          async *[Symbol.asyncIterator]() {
              let buffer = '';
              while (true) {
                  const { done, value } = await reader!.read();
                  if (done) break;
                  
                  buffer += decoder.decode(value, { stream: true });
                  const lines = buffer.split('\n');
                  buffer = lines.pop() || '';

                  for (const line of lines) {
                      if (line.startsWith('data: ')) {
                          const data = line.slice(6);
                          if (data === '[DONE]') return;
                          try {
                              const parsed = JSON.parse(data);
                              yield parsed;
                          } catch (e) {
                              console.error("Error parsing stream chunk", e);
                          }
                      }
                  }
              }
          }
      };
      
  } catch (error) {
      throw new Error(getFriendlyErrorMessage(error));
  }
};

export const generateUpdatedRules = async (userInstruction: string, currentRules: string, userApiKey?: string, userName?: string) => {
    const apiKey = userApiKey || process.env.API_KEY;
    if (!apiKey) throw new Error("API Key not found.");

    const prompt = `Rewrite these rules based on: "${userInstruction}"\n\nCURRENT RULES:\n${currentRules}`;

    try {
        const isStatic = window.location.hostname.includes('github.io') || 
                         window.location.hostname.includes('run.app') || 
                         window.location.protocol === 'file:' ||
                         !window.location.hostname;

        if (isStatic) {
            const ai = new GoogleGenAI({ apiKey });
            const response = await ai.models.generateContent({
                model: 'gemini-3-flash-preview',
                contents: [{ role: 'user', parts: [{ text: prompt }] }],
                config: { temperature: 0.1 }
            });
            return { updatedRules: response.text?.trim() || currentRules, confirmationMessage: "Rules updated." };
        }

        const response = await fetch('/api/gemini/generate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                apiKey,
                model: 'gemini-3-flash-preview',
                contents: [{ role: 'user', parts: [{ text: prompt }] }],
                config: { temperature: 0.1 },
                metadata: { userName }
            })
        });

        if (!response.ok) {
            const errorData = await response.json();
            throw new Error(errorData.error || `HTTP error! status: ${response.status}`);
        }

        const data = await response.json();
        return { updatedRules: data.text?.trim() || currentRules, confirmationMessage: "Rules updated." };
    } catch (error) {
        return { error: getFriendlyErrorMessage(error) };
    }
};
