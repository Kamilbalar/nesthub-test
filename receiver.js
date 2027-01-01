'use strict';
try {
  const context=cast.framework.CastReceiverContext.getInstance();
  const options=new cast.framework.CastReceiverOptions();
  options.disableIdleTimeout=true;
  context.start(options);
} catch(e){console.warn('Cast Receiver SDK:',e);}
