import { supabaseAdmin } from '../config/supabase.js';

const saveAIReviewRun = async (record) => {
  if (!supabaseAdmin) {
    console.error('AI training record was not saved: SUPABASE_SERVICE_ROLE_KEY is not configured.');
    return false;
  }

  try {
    const { error } = await supabaseAdmin
      .from('ai_review_analysis_training')
      .insert({
        product_item_id: record.productItemId,
        product_name: record.productName,
        provider: record.provider,
        model_name: record.modelName,
        prompt_version: record.promptVersion,
        product_signals: record.productSignals,
        product_signals_score: record.productSignalsScore,
        review_sentiment_score: record.reviewSentimentScore,
        combined_trust_score: record.combinedTrustScore,
        review_count: record.reviewCount,
        comment_count: record.commentCount,
        model_input: record.modelInput,
        prompt_text: record.promptText,
        generation_config: record.generationConfig,
        model_output: record.modelOutput,
        normalized_analysis: record.normalizedAnalysis,
      });

    if (error) {
      console.error('Unable to save AI training record:', {
        code: error.code,
        message: error.message,
      });
      return false;
    }

    return true;
  } catch (error) {
    console.error('Unable to save AI training record:', error.message);
    return false;
  }
};

export default saveAIReviewRun;
