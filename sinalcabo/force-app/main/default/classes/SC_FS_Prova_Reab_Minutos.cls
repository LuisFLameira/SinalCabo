/**
 * PROVA do milestone da reabertura (fsbuild, 09/12/2026). Nao e codigo de producao.
 * Devolve os minutos do milestone a partir de um campo da ordem.
 * Versao 2: uma so consulta por transaccao. A plataforma chama a classe uma vez por ordem
 * e por gravacao, dentro da mesma transaccao; a primeira chamada carrega todas as ordens
 * com reabertura aberta (o proprio criterio do milestone) e as seguintes leem da cache.
 */
global without sharing class SC_FS_Prova_Reab_Minutos implements Support.MilestoneTriggerTimeCalculator {
    private static Map<Id, Integer> cache;
    global Integer calculateMilestoneTriggerTime(String caseId, String milestoneTypeId) {
        if (cache == null || !cache.containsKey(caseId)) {
            if (cache == null) { cache = new Map<Id, Integer>(); }
            for (WorkOrder w : [SELECT Id, Prova_Reab_Minutos__c FROM WorkOrder
                                WHERE Id = :caseId OR (Prova_Reab_Inicio__c != null AND Prova_Reab_Fim__c = null)]) {
                cache.put(w.Id, w.Prova_Reab_Minutos__c == null ? null : Integer.valueOf(w.Prova_Reab_Minutos__c));
            }
            System.debug(LoggingLevel.WARN, 'PROVA-REAB cache carregada: ' + cache.size() + ' soql=' + Limits.getQueries());
        }
        Integer m = cache.get(caseId);
        return (m == null || m < 1) ? 1 : m;
    }
}