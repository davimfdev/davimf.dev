import { CollectionEditor } from '../CollectionEditor';
import { ConfigMapEditor } from '../ConfigMapEditor';
import { useDashboardContext } from '../dashboardContext';
import { moduleFields } from './fields';

export function ModulesSection() {
  const { data, saveModules, mutateCollection } = useDashboardContext();
  const disabled = Array.isArray(data.config.disabled_modules) ? data.config.disabled_modules : [];
  return (
    <>
      {data.guild.accessLevel === 'support' && <ConfigMapEditor title="Módulos do bot" column="toggles" fields={moduleFields}
        values={Object.fromEntries(moduleFields.map(({ key }) => [key, !disabled.includes(key)]))}
        onSave={(_column, values) => saveModules(moduleFields.map(({ key }) => key).filter((key) => !values[key]))} />}
      <CollectionEditor title="Categorias de tickets" collection="ticket-categories" items={data.collections.ticketCategories ?? []} fields={[{key:'name',label:'Nome',kind:'string'},{key:'description',label:'Descrição',kind:'string'},{key:'position',label:'Posição',kind:'number'}]} onCreate={(payload) => mutateCollection('ticket-categories','POST',payload)} onUpdate={(id,payload) => mutateCollection('ticket-categories','PATCH',payload,id)} />
      <CollectionEditor title="Itens da loja" collection="shop-items" items={data.collections.shopItems ?? []} fields={[{key:'name',label:'Nome',kind:'string'},{key:'type',label:'Tipo',kind:'string'},{key:'price',label:'Preço',kind:'number'}]} onCreate={(payload) => mutateCollection('shop-items','POST',payload)} onUpdate={(id,payload) => mutateCollection('shop-items','PATCH',payload,id)} onDelete={(id) => mutateCollection('shop-items','DELETE',{},id)} />
    </>
  );
}
